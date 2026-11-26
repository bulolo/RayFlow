package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.config.properties.RayflowCoreProperties;
import com.rayflow.server.mapper.SchedulerExecutionMapper;
import com.rayflow.server.mapper.SchedulerNodeExecutionMapper;
import com.rayflow.server.mapper.SchedulerWorkflowMapper;
import com.rayflow.server.mapper.SchedulerWorkflowNodeMapper;
import com.rayflow.server.mapper.SchedulerWorkflowVersionMapper;
import com.rayflow.server.model.entity.SchedulerExecution;
import com.rayflow.server.model.entity.SchedulerWorkflow;
import com.rayflow.server.model.entity.SchedulerWorkflowNode;
import com.rayflow.server.model.entity.SchedulerWorkflowVersion;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.request.scheduler.SchedulerDefinitionRequest;
import com.rayflow.server.model.request.scheduler.SchedulerWorkflowRequest;
import com.rayflow.server.model.request.scheduler.SchedulerWorkflowCopyRequest;
import com.rayflow.server.model.response.scheduler.SchedulerDefinitionResponse;
import com.rayflow.server.model.response.scheduler.SchedulerValidationResponse;
import com.rayflow.server.model.response.scheduler.SchedulerVersionResponse;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.any;
import static org.mockito.Mockito.argThat;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class SchedulerWorkflowServiceTest {

    @Test
    void retentionKeepsRecentVersionsAndAnOlderRunningVersion() {
        SchedulerWorkflowVersion latest = version(5L);
        SchedulerWorkflowVersion previous = version(4L);

        assertEquals(
                Set.of(5L, 4L, 2L),
                SchedulerWorkflowService.retainedWorkflowVersionIds(List.of(latest, previous), Set.of(2L)));
    }

    @Test
    void retentionDoesNotDuplicateRunningVersionAlreadyAmongRecentVersions() {
        SchedulerWorkflowVersion latest = version(5L);
        SchedulerWorkflowVersion previous = version(4L);

        assertEquals(
                Set.of(5L, 4L),
                SchedulerWorkflowService.retainedWorkflowVersionIds(List.of(latest, previous), Set.of(4L)));
    }

    @Test
    void retentionKeepsEveryRunningVersionForConcurrentWorkflows() {
        SchedulerWorkflowVersion latest = version(5L);

        assertEquals(
                Set.of(5L, 2L, 3L),
                SchedulerWorkflowService.retainedWorkflowVersionIds(List.of(latest), Set.of(2L, 3L)));
    }

    @Test
    void creatingActiveWorkflowIsBlockedBeforePersistence() {
        TenantAccessService tenantAccessService = mock(TenantAccessService.class);
        SchedulerWorkflowVersionMapper versionMapper = mock(SchedulerWorkflowVersionMapper.class);
        when(tenantAccessService.requireCurrentTenantId()).thenReturn(1L);
        SchedulerWorkflowService service = service(
                tenantAccessService,
                mock(SchedulerWorkflowDefinitionService.class),
                versionMapper);
        SchedulerWorkflowRequest request = new SchedulerWorkflowRequest();
        request.setWorkflowName("active-without-version");
        request.setStatus("ACTIVE");

        assertThrows(BusinessException.class, () -> service.createWorkflow(request));
        verifyNoInteractions(versionMapper);
    }

    @Test
    void publishingWorkflowRequiresRunnablePublishedJobs() {
        SchedulerWorkflowDefinitionService definitionService = mock(SchedulerWorkflowDefinitionService.class);
        SchedulerWorkflowVersionMapper versionMapper = mock(SchedulerWorkflowVersionMapper.class);
        SchedulerWorkflowService service = spy(service(
                mock(TenantAccessService.class), definitionService, versionMapper));
        SchedulerWorkflow workflow = new SchedulerWorkflow();
        workflow.setId(21L);
        workflow.setTenantId(1L);
        SchedulerValidationResponse validation = SchedulerValidationResponse.builder()
                .valid(true)
                .errors(List.of())
                .warnings(List.of())
                .build();

        doReturn(workflow).when(service).getRequired(21L);
        doReturn(validation).when(service).validateCurrentDefinition(21L);
        when(definitionService.countNodes(21L)).thenReturn(1);
        doThrow(BusinessException.class)
                .when(definitionService).assertPublishableCurrentDefinition(21L, 1L);

        assertThrows(BusinessException.class, () -> service.publishVersion(21L, null));
        verifyNoInteractions(versionMapper);
    }

    @Test
    void updatingWorkflowCanRemoveItsAlertChannel() {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""), SchedulerWorkflow.class);
        var mapper = mock(SchedulerWorkflowMapper.class);
        var service = spy(service(mock(TenantAccessService.class),
                mock(SchedulerWorkflowDefinitionService.class), mock(SchedulerWorkflowVersionMapper.class)));
        ReflectionTestUtils.setField(service, "baseMapper", mapper);
        var workflow = new SchedulerWorkflow();
        workflow.setId(21L);
        workflow.setTenantId(2L);
        workflow.setAlertChannelId(22L);
        doReturn(workflow).when(service).getRequired(21L);
        doReturn(null).when(service).toWorkflowResponse(workflow);
        var request = new SchedulerWorkflowRequest();
        request.setWorkflowName("workflow");

        service.updateWorkflow(21L, request);

        assertNull(workflow.getAlertChannelId());
        verify(mapper).update(eq(workflow), argThat(SchedulerWorkflowServiceTest::explicitlyClearsAlertChannel));
    }

    @ParameterizedTest
    @ValueSource(strings = {"9", "null"})
    void rollbackRestoresVersionedDefinitionAndPreservesLiveWorkflowSettings(String alertChannel) throws Exception {
        MapperBuilderAssistant assistant = new MapperBuilderAssistant(new MybatisConfiguration(), "rollback-test");
        TableInfoHelper.initTableInfo(assistant, SchedulerWorkflow.class);
        TableInfoHelper.initTableInfo(assistant, SchedulerWorkflowNode.class);
        TableInfoHelper.initTableInfo(assistant, SchedulerWorkflowVersion.class);
        TableInfoHelper.initTableInfo(assistant, SchedulerExecution.class);
        TenantAccessService tenantAccessService = mock(TenantAccessService.class);
        SchedulerWorkflowDefinitionService definitionService = mock(SchedulerWorkflowDefinitionService.class);
        SchedulerWorkflowVersionMapper versionMapper = mock(SchedulerWorkflowVersionMapper.class);
        SchedulerWorkflowMapper workflowMapper = mock(SchedulerWorkflowMapper.class);
        SchedulerExecutionMapper executionMapper = mock(SchedulerExecutionMapper.class);
        SchedulerWorkflowNodeMapper nodeMapper = mock(SchedulerWorkflowNodeMapper.class);
        SchedulerCronService cronService = mock(SchedulerCronService.class);
        UserService userService = mock(UserService.class);
        SystemDefaultsService defaultsService = mock(SystemDefaultsService.class);
        ObjectMapper objectMapper = new ObjectMapper();
        SchedulerWorkflowService service = spy(new SchedulerWorkflowService(
                tenantAccessService,
                definitionService,
                versionMapper,
                executionMapper,
                mock(SchedulerNodeExecutionMapper.class),
                nodeMapper,
                mock(SchedulerExecutionLogService.class),
                objectMapper,
                new RayflowCoreProperties("Asia/Shanghai", "EE", null, "test", null),
                cronService,
                userService,
                defaultsService));
        ReflectionTestUtils.setField(service, "baseMapper", workflowMapper);

        SchedulerWorkflow workflow = new SchedulerWorkflow();
        workflow.setId(21L);
        workflow.setTenantId(1L);
        workflow.setCreatedBy(7L);
        workflow.setWorkflowName("current-name");
        workflow.setDescription("current-description");
        workflow.setCron("0 0/15 * * * ?");
        workflow.setPeriod("每 15 分钟");
        workflow.setTimezone("UTC");
        workflow.setStatus("PAUSED");
        workflow.setExecutionMode("TOPOLOGY");
        workflow.setFailureStrategy("BLOCK_ALL");
        workflow.setConcurrentPolicy("SERIAL_RUNS");
        workflow.setAlertChannelId(22L);
        doReturn(workflow).when(service).getRequired(21L);

        SchedulerWorkflowVersion source = new SchedulerWorkflowVersion();
        source.setId(3L);
        source.setWorkflowId(21L);
        source.setTenantId(1L);
        source.setVersionNo(3);
        source.setVersionName("V3");
        source.setSnapshotJson("""
                {
                  "workflow": {
                    "workflowName": "restored-name",
                    "description": "restored-description",
                    "cron": "0 0/5 * * * ?",
                    "period": "每 5 分钟",
                    "timezone": "Asia/Shanghai",
                    "status": "PAUSED",
                    "executionMode": "SERIAL_QUEUE",
                    "failureStrategy": "CONTINUE_NEXT",
                    "concurrentPolicy": "CONCURRENT",
                    "alertChannelId": %s,
                    "alertRule": "FAILED,SUCCESS"
                  },
                  "nodes": [{"nodeKey":"node_a","jobId":20,"maxRetries":2,"executionEnabled":true}],
                  "edges": [],
                  "variables": [{"variableKey":"biz_date","variableValue":"2026-09-01"}]
                }
                """.formatted(alertChannel));
        SchedulerWorkflowVersion latest = new SchedulerWorkflowVersion();
        latest.setId(5L);
        latest.setVersionNo(5);
        when(versionMapper.selectOne(any())).thenReturn(source, latest);
        when(versionMapper.selectList(any())).thenReturn(List.of());
        when(nodeMapper.selectList(any())).thenReturn(List.of());
        when(executionMapper.selectList(any())).thenReturn(List.of());
        when(executionMapper.selectCount(any())).thenReturn(0L);
        when(workflowMapper.selectCount(any())).thenReturn(0L);
        when(definitionService.toDefinitionRequest(any())).thenCallRealMethod();
        when(definitionService.validateDefinition(any())).thenReturn(SchedulerValidationResponse.builder()
                .valid(true).errors(List.of()).warnings(List.of()).build());
        when(definitionService.updateDefinition(any(), any(), any())).thenReturn(new SchedulerDefinitionResponse());
        SchedulerDefinitionResponse normalized = objectMapper.readValue(source.getSnapshotJson(), SchedulerDefinitionResponse.class);
        when(definitionService.buildDefinitionResponse(any(), any())).thenReturn(normalized);
        User operator = new User();
        operator.setId(7L);
        when(tenantAccessService.requireCurrentUser()).thenReturn(operator);
        when(userService.listByIds(any())).thenReturn(List.of());
        when(defaultsService.workflowVersionRetention(1L)).thenReturn(5);

        SchedulerVersionResponse result = service.rollbackVersion(21L, 3L);

        assertEquals("V6", result.getVersionName());
        assertEquals("回滚自 V3", result.getRemark());
        ArgumentCaptor<SchedulerWorkflow> workflowCaptor = ArgumentCaptor.forClass(SchedulerWorkflow.class);
        Long expectedAlertChannel = "null".equals(alertChannel) ? null : Long.valueOf(alertChannel);
        if (expectedAlertChannel == null) {
            verify(workflowMapper).update(workflowCaptor.capture(), argThat(SchedulerWorkflowServiceTest::explicitlyClearsAlertChannel));
        } else {
            verify(workflowMapper).updateById(workflowCaptor.capture());
        }
        SchedulerWorkflow restored = workflowCaptor.getValue();
        assertEquals("current-name", restored.getWorkflowName());
        assertEquals("current-description", restored.getDescription());
        assertEquals("0 0/15 * * * ?", restored.getCron());
        assertEquals("每 15 分钟", restored.getPeriod());
        assertEquals("UTC", restored.getTimezone());
        assertEquals("PAUSED", restored.getStatus());
        assertEquals("SERIAL_QUEUE", restored.getExecutionMode());
        assertEquals("CONTINUE_NEXT", restored.getFailureStrategy());
        assertEquals("CONCURRENT", restored.getConcurrentPolicy());
        assertEquals(expectedAlertChannel, restored.getAlertChannelId());
        assertEquals("FAILED,SUCCESS", restored.getAlertRule());
        ArgumentCaptor<SchedulerDefinitionRequest> definitionCaptor = ArgumentCaptor.forClass(SchedulerDefinitionRequest.class);
        verify(definitionService).updateDefinition(eq(workflow), any(), definitionCaptor.capture());
        assertEquals("node_a", definitionCaptor.getValue().getNodes().get(0).getNodeKey());
        assertEquals("biz_date", definitionCaptor.getValue().getVariables().get(0).getVariableKey());
        verify(definitionService).assertPublishableCurrentDefinition(21L, 1L);
        ArgumentCaptor<SchedulerWorkflowVersion> versionCaptor = ArgumentCaptor.forClass(SchedulerWorkflowVersion.class);
        verify(versionMapper).insert(versionCaptor.capture());
        SchedulerWorkflowVersion rollbackVersion = versionCaptor.getValue();
        assertEquals(6, rollbackVersion.getVersionNo());
        assertEquals("V6", rollbackVersion.getVersionName());
        assertEquals("回滚自 V3", rollbackVersion.getRemark());
        SchedulerDefinitionResponse rollbackSnapshot = objectMapper.readValue(
                rollbackVersion.getSnapshotJson(), SchedulerDefinitionResponse.class);
        assertEquals("SERIAL_QUEUE", rollbackSnapshot.getWorkflow().getExecutionMode());
        assertEquals(expectedAlertChannel, rollbackSnapshot.getWorkflow().getAlertChannelId());
        assertEquals("node_a", rollbackSnapshot.getNodes().get(0).getNodeKey());
    }

    @Test
    void copyResetsRuntimeAndHistoryWhilePreservingSettingsAndSource() {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""), SchedulerWorkflow.class);
        var access = mock(TenantAccessService.class);
        var definitions = mock(SchedulerWorkflowDefinitionService.class);
        var versions = mock(SchedulerWorkflowVersionMapper.class);
        var mapper = mock(SchedulerWorkflowMapper.class);
        var service = spy(service(access, definitions, versions));
        ReflectionTestUtils.setField(service, "baseMapper", mapper);
        var source = new SchedulerWorkflow();
        source.setId(10L); source.setTenantId(2L); source.setCreatedBy(3L);
        source.setWorkflowName("source"); source.setDescription("description");
        source.setStatus("ACTIVE"); source.setCron("0 0 * * * ?"); source.setTimezone("Asia/Shanghai");
        source.setExecutionMode("SERIAL_QUEUE"); source.setFailureStrategy("CONTINUE_NEXT");
        source.setConcurrentPolicy("CONCURRENT"); source.setAlertChannelId(9L); source.setAlertRule("FAILED");
        source.setLastRunTime(java.time.LocalDateTime.now()); source.setNextRunTime(java.time.LocalDateTime.now());
        source.setCreatedAt(java.time.LocalDateTime.now()); source.setUpdatedAt(java.time.LocalDateTime.now());
        var operator = new User(); operator.setId(7L);
        when(access.requireCurrentUser()).thenReturn(operator);
        doReturn(source).when(service).getRequired(10L);
        when(mapper.selectCount(any())).thenReturn(0L);
        doAnswer(invocation -> {
            SchedulerWorkflow copy = invocation.getArgument(0);
            assertNull(copy.getId());
            copy.setId(11L); return true;
        }).when(service).save(any(SchedulerWorkflow.class));
        doReturn(null).when(service).toWorkflowResponse(any(SchedulerWorkflow.class));
        var request = new SchedulerWorkflowCopyRequest();
        request.setWorkflowName(" copy ");
        service.copyWorkflow(10L, request);
        var captured = ArgumentCaptor.forClass(SchedulerWorkflow.class);
        verify(definitions).copyDefinition(eq(source), captured.capture());
        var copy = captured.getValue();
        assertEquals(11L, copy.getId()); assertEquals(2L, copy.getTenantId()); assertEquals(7L, copy.getCreatedBy());
        assertEquals("copy", copy.getWorkflowName()); assertEquals("description", copy.getDescription());
        assertEquals("PAUSED", copy.getStatus()); assertEquals(source.getCron(), copy.getCron());
        assertEquals(source.getTimezone(), copy.getTimezone()); assertEquals(source.getExecutionMode(), copy.getExecutionMode());
        assertEquals(source.getFailureStrategy(), copy.getFailureStrategy()); assertEquals(source.getConcurrentPolicy(), copy.getConcurrentPolicy());
        assertEquals(source.getAlertChannelId(), copy.getAlertChannelId()); assertEquals(source.getAlertRule(), copy.getAlertRule());
        assertNull(copy.getLastRunTime()); assertNull(copy.getNextRunTime());
        assertNull(copy.getCreatedAt()); assertNull(copy.getUpdatedAt());
        assertEquals("ACTIVE", source.getStatus()); assertEquals(10L, source.getId());
        verifyNoInteractions(versions);
        when(mapper.selectCount(any())).thenReturn(1L);
        assertThrows(BusinessException.class, () -> service.copyWorkflow(10L, request));
        doThrow(new BusinessException(404, "not found")).when(service).getRequired(20L);
        assertThrows(BusinessException.class, () -> service.copyWorkflow(20L, request));
    }

    private static boolean explicitlyClearsAlertChannel(Object wrapper) {
        return wrapper instanceof LambdaUpdateWrapper<?> update
                && update.getSqlSet().startsWith("alert_channel_id=")
                && update.getParamNameValuePairs().containsValue(null);
    }

    private static SchedulerWorkflowService service(
            TenantAccessService tenantAccessService,
            SchedulerWorkflowDefinitionService definitionService,
            SchedulerWorkflowVersionMapper versionMapper) {
        return new SchedulerWorkflowService(
                tenantAccessService,
                definitionService,
                versionMapper,
                mock(SchedulerExecutionMapper.class),
                mock(SchedulerNodeExecutionMapper.class),
                mock(SchedulerWorkflowNodeMapper.class),
                mock(SchedulerExecutionLogService.class),
                mock(ObjectMapper.class),
                new RayflowCoreProperties("Asia/Shanghai", "EE", null, "test", null),
                mock(SchedulerCronService.class),
                mock(UserService.class),
                mock(SystemDefaultsService.class));
    }

    private static SchedulerWorkflowVersion version(Long id) {
        SchedulerWorkflowVersion version = new SchedulerWorkflowVersion();
        version.setId(id);
        return version;
    }
}
