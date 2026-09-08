package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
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
import com.rayflow.server.model.response.scheduler.SchedulerDefinitionResponse;
import com.rayflow.server.model.response.scheduler.SchedulerValidationResponse;
import com.rayflow.server.model.response.scheduler.SchedulerVersionResponse;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.any;
import static org.mockito.Mockito.doReturn;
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
    void rollbackRestoresCompleteSnapshotAndPublishesNewLatestVersion() throws Exception {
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
                mock(ProjectAccessService.class),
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
        workflow.setStatus("PAUSED");
        workflow.setExecutionMode("TOPOLOGY");
        workflow.setFailureStrategy("BLOCK_ALL");
        workflow.setConcurrentPolicy("SERIAL_RUNS");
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
                    "alertChannelId": 9,
                    "alertRule": "FAILED,SUCCESS"
                  },
                  "nodes": [{"nodeKey":"node_a","jobId":20,"maxRetries":2,"executionEnabled":true}],
                  "edges": [],
                  "variables": [{"variableKey":"biz_date","variableValue":"2026-09-01"}]
                }
                """);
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
        verify(workflowMapper).updateById(workflowCaptor.capture());
        SchedulerWorkflow restored = workflowCaptor.getValue();
        assertEquals("restored-name", restored.getWorkflowName());
        assertEquals("restored-description", restored.getDescription());
        assertEquals("0 0/5 * * * ?", restored.getCron());
        assertEquals("SERIAL_QUEUE", restored.getExecutionMode());
        assertEquals("CONTINUE_NEXT", restored.getFailureStrategy());
        assertEquals("CONCURRENT", restored.getConcurrentPolicy());
        assertEquals(9L, restored.getAlertChannelId());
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
        assertEquals("node_a", rollbackSnapshot.getNodes().get(0).getNodeKey());
    }

    private static SchedulerWorkflowService service(
            TenantAccessService tenantAccessService,
            SchedulerWorkflowDefinitionService definitionService,
            SchedulerWorkflowVersionMapper versionMapper) {
        return new SchedulerWorkflowService(
                tenantAccessService,
                mock(ProjectAccessService.class),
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
