package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.mapper.FlinkJobMapper;
import com.rayflow.server.mapper.FlinkJobVersionMapper;
import com.rayflow.server.mapper.SchedulerWorkflowEdgeMapper;
import com.rayflow.server.mapper.SchedulerWorkflowNodeMapper;
import com.rayflow.server.mapper.SchedulerWorkflowVariableMapper;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.FlinkJobVersion;
import com.rayflow.server.model.entity.SchedulerWorkflow;
import com.rayflow.server.model.entity.SchedulerWorkflowNode;
import com.rayflow.server.model.enums.PublishStatus;
import com.rayflow.server.model.response.scheduler.SchedulerDefinitionResponse;
import com.rayflow.server.model.response.scheduler.SchedulerEdgeResponse;
import com.rayflow.server.model.response.scheduler.SchedulerNodeResponse;
import com.rayflow.server.model.response.scheduler.SchedulerVariableResponse;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class SchedulerWorkflowDefinitionServiceTest {

    @BeforeAll
    static void initTableInfo() {
        MapperBuilderAssistant assistant = new MapperBuilderAssistant(new MybatisConfiguration(), "");
        TableInfoHelper.initTableInfo(assistant, FlinkJob.class);
        TableInfoHelper.initTableInfo(assistant, SchedulerWorkflowNode.class);
    }

    @Test
    void runnableCheckAllowsOutdatedJobWhenLatestVersionExists() {
        FlinkJob job = job(PublishStatus.OUTDATED.value(), "standalone");
        FlinkJobMapper jobMapper = jobMapper(job);
        FlinkJobVersionMapper versionMapper = mock(FlinkJobVersionMapper.class);
        SchedulerWorkflowDefinitionService service = service(jobMapper, versionMapper);

        when(versionMapper.selectLatestSummaries(2L, List.of(20L)))
                .thenReturn(List.of(version("V3", null, null)));

        assertDoesNotThrow(() -> service.assertRunnablePublishedJobs(List.of(node()), 2L));
    }

    @Test
    void runnableCheckBlocksJobWithoutPublishedVersion() {
        FlinkJob job = job(PublishStatus.UNPUBLISHED.value(), "standalone");
        FlinkJobMapper jobMapper = jobMapper(job);
        FlinkJobVersionMapper versionMapper = mock(FlinkJobVersionMapper.class);
        SchedulerWorkflowDefinitionService service = service(jobMapper, versionMapper);

        when(versionMapper.selectLatestSummaries(2L, List.of(20L))).thenReturn(List.of());

        assertThrows(BusinessException.class, () -> service.assertRunnablePublishedJobs(List.of(node()), 2L));
    }

    @Test
    void publishableCheckAllowsDisabledJobWithoutPublishedVersion() {
        FlinkJob job = job(PublishStatus.UNPUBLISHED.value(), "standalone");
        FlinkJobMapper jobMapper = jobMapper(job);
        FlinkJobVersionMapper versionMapper = mock(FlinkJobVersionMapper.class);
        SchedulerWorkflowNodeMapper nodeMapper = mock(SchedulerWorkflowNodeMapper.class);
        SchedulerWorkflowDefinitionService service = service(jobMapper, versionMapper, nodeMapper);

        when(nodeMapper.selectList(any())).thenReturn(List.of(node(false)));
        when(versionMapper.selectLatestSummaries(2L, List.of(20L))).thenReturn(List.of());

        assertDoesNotThrow(() -> service.assertPublishableCurrentDefinition(10L, 2L));
    }

    @Test
    void runnableCheckBlocksK8sApplicationWhenImageIsNotPublished() {
        FlinkJob job = job(PublishStatus.PUBLISHED.value(), "k8s-application");
        FlinkJobMapper jobMapper = jobMapper(job);
        FlinkJobVersionMapper versionMapper = mock(FlinkJobVersionMapper.class);
        SchedulerWorkflowDefinitionService service = service(jobMapper, versionMapper);

        when(versionMapper.selectLatestSummaries(2L, List.of(20L)))
                .thenReturn(List.of(version("V2", PublishStatus.BUILDING.value(), null)));

        assertThrows(BusinessException.class, () -> service.assertRunnablePublishedJobs(List.of(node()), 2L));
    }

    @Test
    void versionSnapshotConversionKeepsEveryExecutableDefinitionField() {
        SchedulerWorkflowDefinitionService service = service(mock(FlinkJobMapper.class), mock(FlinkJobVersionMapper.class));
        SchedulerDefinitionResponse snapshot = SchedulerDefinitionResponse.builder()
                .nodes(List.of(SchedulerNodeResponse.builder()
                        .nodeKey("node_a")
                        .jobId(20L)
                        .maxRetries(3)
                        .retryInterval(90)
                        .timeoutMinutes(15)
                        .onTimeout("KILL_AND_ALARM")
                        .executionEnabled(false)
                        .positionX(120)
                        .positionY(80)
                        .build()))
                .edges(List.of(SchedulerEdgeResponse.builder()
                        .fromNodeKey("node_a")
                        .toNodeKey("node_b")
                        .strategy("WAIT_ENDED")
                        .build()))
                .variables(List.of(SchedulerVariableResponse.builder()
                        .variableKey("biz_date")
                        .variableValue("2026-09-01")
                        .build()))
                .build();

        var request = service.toDefinitionRequest(snapshot);

        assertEquals("node_a", request.getNodes().get(0).getNodeKey());
        assertEquals(20L, request.getNodes().get(0).getJobId());
        assertEquals(3, request.getNodes().get(0).getMaxRetries());
        assertEquals(90, request.getNodes().get(0).getRetryInterval());
        assertEquals(15, request.getNodes().get(0).getTimeoutMinutes());
        assertEquals("KILL_AND_ALARM", request.getNodes().get(0).getOnTimeout());
        assertFalse(request.getNodes().get(0).getExecutionEnabled());
        assertEquals(120, request.getNodes().get(0).getPositionX());
        assertEquals(80, request.getNodes().get(0).getPositionY());
        assertEquals("WAIT_ENDED", request.getEdges().get(0).getStrategy());
        assertEquals("biz_date", request.getVariables().get(0).getVariableKey());
        assertEquals("2026-09-01", request.getVariables().get(0).getVariableValue());
    }

    @Test
    void definitionResponseAllowsShellNodeWithoutFlinkJob() {
        TenantAccessService tenantAccessService = mock(TenantAccessService.class);
        SchedulerWorkflowNodeMapper nodeMapper = mock(SchedulerWorkflowNodeMapper.class);
        SchedulerWorkflowEdgeMapper edgeMapper = mock(SchedulerWorkflowEdgeMapper.class);
        SchedulerWorkflowVariableMapper variableMapper = mock(SchedulerWorkflowVariableMapper.class);
        SchedulerWorkflowDefinitionService service = new SchedulerWorkflowDefinitionService(
                tenantAccessService,
                mock(FlinkJobService.class),
                mock(FlinkJobMapper.class),
                mock(FlinkJobVersionMapper.class),
                mock(FlinkJobVersionService.class),
                mock(ServerConnectionService.class),
                nodeMapper,
                edgeMapper,
                variableMapper,
                mock(SchedulerDefinitionValidator.class));
        SchedulerWorkflow workflow = new SchedulerWorkflow();
        workflow.setId(10L);
        workflow.setTenantId(2L);
        SchedulerWorkflowNode shellNode = new SchedulerWorkflowNode();
        shellNode.setNodeKey("remote_shell");
        shellNode.setNodeType("SHELL");

        when(tenantAccessService.requireCurrentTenantId()).thenReturn(2L);
        when(nodeMapper.selectList(any())).thenReturn(List.of(shellNode));
        when(edgeMapper.selectList(any())).thenReturn(List.of());
        when(variableMapper.selectList(any())).thenReturn(List.of());

        SchedulerDefinitionResponse response = assertDoesNotThrow(
                () -> service.buildDefinitionResponse(workflow, null));

        assertEquals(1, response.getNodes().size());
        assertEquals("SHELL", response.getNodes().get(0).getNodeType());
    }

    private static SchedulerWorkflowDefinitionService service(FlinkJobMapper jobMapper, FlinkJobVersionMapper versionMapper) {
        return service(jobMapper, versionMapper, mock(SchedulerWorkflowNodeMapper.class));
    }

    private static SchedulerWorkflowDefinitionService service(
            FlinkJobMapper jobMapper,
            FlinkJobVersionMapper versionMapper,
            SchedulerWorkflowNodeMapper nodeMapper) {
        FlinkJobService flinkJobService = mock(FlinkJobService.class);
        return new SchedulerWorkflowDefinitionService(
                mock(TenantAccessService.class),
                flinkJobService,
                jobMapper,
                versionMapper,
                mock(FlinkJobVersionService.class),
                mock(ServerConnectionService.class),
                nodeMapper,
                mock(SchedulerWorkflowEdgeMapper.class),
                mock(SchedulerWorkflowVariableMapper.class),
                mock(SchedulerDefinitionValidator.class));
    }

    private static FlinkJobMapper jobMapper(FlinkJob job) {
        FlinkJobMapper mapper = mock(FlinkJobMapper.class);
        when(mapper.selectList(any())).thenReturn(List.of(job));
        return mapper;
    }

    private static SchedulerWorkflowNode node() {
        return node(true);
    }

    private static SchedulerWorkflowNode node(boolean executionEnabled) {
        SchedulerWorkflowNode node = new SchedulerWorkflowNode();
        node.setNodeKey("dwm_order");
        node.setJobId(20L);
        node.setExecutionEnabled(executionEnabled);
        return node;
    }

    private static FlinkJob job(String publishStatus, String executionMode) {
        FlinkJob job = new FlinkJob();
        job.setId(20L);
        job.setTenantId(2L);
        job.setJobName("dwm-order");
        job.setPublishStatus(publishStatus);
        job.setExecutionMode(executionMode);
        return job;
    }

    private static FlinkJobVersion version(String versionName, String imagePublishStatus, String imageUri) {
        FlinkJobVersion version = new FlinkJobVersion();
        version.setJobId(20L);
        version.setTenantId(2L);
        version.setVersionName(versionName);
        version.setImagePublishStatus(imagePublishStatus);
        version.setImageUri(imageUri);
        return version;
    }
}
