package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.mapper.JobVersionMapper;
import com.rayflow.server.mapper.FlinkClusterMapper;
import com.rayflow.server.mapper.StarRocksConnectionMapper;
import com.rayflow.server.mapper.SchedulerWorkflowEdgeMapper;
import com.rayflow.server.mapper.SchedulerWorkflowNodeMapper;
import com.rayflow.server.mapper.SchedulerWorkflowVariableMapper;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobVersion;
import com.rayflow.server.model.entity.SchedulerWorkflow;
import com.rayflow.server.model.entity.SchedulerWorkflowNode;
import com.rayflow.server.model.entity.SchedulerWorkflowEdge;
import com.rayflow.server.model.entity.SchedulerWorkflowVariable;
import com.rayflow.server.model.enums.PublishStatus;
import com.rayflow.server.model.response.scheduler.SchedulerDefinitionResponse;
import com.rayflow.server.model.response.scheduler.SchedulerEdgeResponse;
import com.rayflow.server.model.response.scheduler.SchedulerNodeResponse;
import com.rayflow.server.model.response.scheduler.SchedulerVariableResponse;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.BeanWrapperImpl;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.verify;

class SchedulerWorkflowDefinitionServiceTest {

    @BeforeAll
    static void initTableInfo() {
        MapperBuilderAssistant assistant = new MapperBuilderAssistant(new MybatisConfiguration(), "");
        TableInfoHelper.initTableInfo(assistant, Job.class);
        TableInfoHelper.initTableInfo(assistant, SchedulerWorkflowNode.class);
    }

    @Test
    void runnableCheckAllowsOutdatedJobWhenLatestVersionExists() {
        Job job = job(PublishStatus.OUTDATED.value(), "standalone");
        JobMapper jobMapper = jobMapper(job);
        JobVersionMapper versionMapper = mock(JobVersionMapper.class);
        SchedulerWorkflowDefinitionService service = service(jobMapper, versionMapper);

        when(versionMapper.selectLatestSummaries(2L, List.of(20L)))
                .thenReturn(List.of(version("V3", null, null)));

        assertDoesNotThrow(() -> service.assertRunnablePublishedJobs(List.of(node()), 2L));
    }

    @Test
    void runnableCheckBlocksJobWithoutPublishedVersion() {
        Job job = job(PublishStatus.UNPUBLISHED.value(), "standalone");
        JobMapper jobMapper = jobMapper(job);
        JobVersionMapper versionMapper = mock(JobVersionMapper.class);
        SchedulerWorkflowDefinitionService service = service(jobMapper, versionMapper);

        when(versionMapper.selectLatestSummaries(2L, List.of(20L))).thenReturn(List.of());

        assertThrows(BusinessException.class, () -> service.assertRunnablePublishedJobs(List.of(node()), 2L));
    }

    @Test
    void publishableCheckAllowsDisabledJobWithoutPublishedVersion() {
        Job job = job(PublishStatus.UNPUBLISHED.value(), "standalone");
        JobMapper jobMapper = jobMapper(job);
        JobVersionMapper versionMapper = mock(JobVersionMapper.class);
        SchedulerWorkflowNodeMapper nodeMapper = mock(SchedulerWorkflowNodeMapper.class);
        SchedulerWorkflowDefinitionService service = service(jobMapper, versionMapper, nodeMapper);

        when(nodeMapper.selectList(any())).thenReturn(List.of(node(false)));
        when(versionMapper.selectLatestSummaries(2L, List.of(20L))).thenReturn(List.of());

        assertDoesNotThrow(() -> service.assertPublishableCurrentDefinition(10L, 2L));
    }

    @Test
    void runnableCheckBlocksK8sApplicationWhenImageIsNotPublished() {
        Job job = job(PublishStatus.PUBLISHED.value(), "k8s-application");
        JobMapper jobMapper = jobMapper(job);
        JobVersionMapper versionMapper = mock(JobVersionMapper.class);
        SchedulerWorkflowDefinitionService service = service(jobMapper, versionMapper);

        when(versionMapper.selectLatestSummaries(2L, List.of(20L)))
                .thenReturn(List.of(version("V2", PublishStatus.BUILDING.value(), null)));

        assertThrows(BusinessException.class, () -> service.assertRunnablePublishedJobs(List.of(node()), 2L));
    }

    @Test
    void versionSnapshotConversionKeepsEveryExecutableDefinitionField() {
        SchedulerWorkflowDefinitionService service = service(mock(JobMapper.class), mock(JobVersionMapper.class));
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
                mock(JobService.class),
                mock(JobMapper.class),
                mock(JobVersionMapper.class),
                mock(FlinkClusterMapper.class),
                mock(StarRocksConnectionMapper.class),
                mock(JobVersionService.class),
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

    @Test
    void copiesDraftChildrenWithFreshIdentityAndPreservesBindingsAndLayout() {
        var access = mock(TenantAccessService.class);
        var nodes = mock(SchedulerWorkflowNodeMapper.class);
        var edges = mock(SchedulerWorkflowEdgeMapper.class);
        var variables = mock(SchedulerWorkflowVariableMapper.class);
        var jobs = mock(JobMapper.class);
        var service = new SchedulerWorkflowDefinitionService(access, mock(JobService.class), jobs,
                mock(JobVersionMapper.class), mock(FlinkClusterMapper.class), mock(StarRocksConnectionMapper.class),
                mock(JobVersionService.class), mock(ServerConnectionService.class),
                nodes, edges, variables, mock(SchedulerDefinitionValidator.class));
        var source = new SchedulerWorkflow(); source.setId(10L); source.setTenantId(2L);
        var target = new SchedulerWorkflow(); target.setId(11L); target.setTenantId(2L);
        var node = node(false); node.setId(100L); node.setWorkflowId(10L); node.setTenantId(2L);
        node.setNodeType("SHELL"); node.setShellScript("echo hello"); node.setServerConnectionId(8L);
        node.setShellWorkingDirectory("/tmp"); node.setPositionX(120); node.setPositionY(200);
        node.setMaxRetries(3); node.setRetryInterval(30); node.setTimeoutMinutes(5); node.setOnTimeout("KILL_AND_ALARM");
        var edge = new SchedulerWorkflowEdge();
        edge.setId(200L); edge.setWorkflowId(10L); edge.setTenantId(2L);
        edge.setFromNodeKey("start"); edge.setToNodeKey(node.getNodeKey()); edge.setStrategy("WAIT_ENDED");
        var variable = new SchedulerWorkflowVariable();
        variable.setId(300L); variable.setWorkflowId(10L); variable.setTenantId(2L);
        variable.setVariableKey("biz_date"); variable.setVariableValue("2026-09-30");
        when(nodes.selectList(any())).thenReturn(List.of(node));
        when(edges.selectList(any())).thenReturn(List.of(edge));
        when(variables.selectList(any())).thenReturn(List.of(variable));
        service.copyDefinition(source, target);
        var nodeCopy = ArgumentCaptor.forClass(SchedulerWorkflowNode.class);
        var edgeCopy = ArgumentCaptor.forClass(SchedulerWorkflowEdge.class);
        var variableCopy = ArgumentCaptor.forClass(SchedulerWorkflowVariable.class);
        verify(nodes).insert(nodeCopy.capture());
        verify(edges).insert(edgeCopy.capture());
        verify(variables).insert(variableCopy.capture());
        for (var pair : List.of(new Object[]{node,nodeCopy.getValue()},new Object[]{edge,edgeCopy.getValue()},new Object[]{variable,variableCopy.getValue()})) {
            var oldBean = new BeanWrapperImpl(pair[0]);
            var newBean = new BeanWrapperImpl(pair[1]);
            for (var property : oldBean.getPropertyDescriptors()) {
                String name = property.getName();
                if (pair[0] == node && List.of("serverConnectionId", "shellScript", "shellWorkingDirectory").contains(name)) {
                    assertNull(newBean.getPropertyValue(name), name);
                    continue;
                }
                if (List.of("id","workflowId","createdAt","updatedAt","deleted").contains(name)) continue;
                assertEquals(oldBean.getPropertyValue(name), newBean.getPropertyValue(name), name);
            }
            assertNull(newBean.getPropertyValue("id"));
            assertEquals(11L, newBean.getPropertyValue("workflowId"));
            assertEquals(10L, oldBean.getPropertyValue("workflowId"));
        }
        when(access.requireCurrentTenantId()).thenReturn(2L);
        var job = job("PUBLISHED", "standalone"); job.setRuntimeMode("BATCH");
        when(jobs.selectList(any())).thenReturn(List.of(job));
        node.setNodeType("FLINK");
        assertEquals("BATCH", service.buildDefinitionResponse(source,null).getNodes().get(0).getJobRuntimeMode());
        node.setNodeType("SHELL"); node.setServerConnectionId(null);
        assertNull(service.buildDefinitionResponse(source,null).getNodes().get(0).getJobRuntimeMode());
        target.setTenantId(3L);
        assertThrows(BusinessException.class, () -> service.copyDefinition(source, target));
    }

    private static SchedulerWorkflowDefinitionService service(JobMapper jobMapper, JobVersionMapper versionMapper) {
        return service(jobMapper, versionMapper, mock(SchedulerWorkflowNodeMapper.class));
    }

    private static SchedulerWorkflowDefinitionService service(
            JobMapper jobMapper,
            JobVersionMapper versionMapper,
            SchedulerWorkflowNodeMapper nodeMapper) {
        JobService jobService = mock(JobService.class);
        return new SchedulerWorkflowDefinitionService(
                mock(TenantAccessService.class),
                jobService,
                jobMapper,
                versionMapper,
                mock(FlinkClusterMapper.class),
                mock(StarRocksConnectionMapper.class),
                mock(JobVersionService.class),
                mock(ServerConnectionService.class),
                nodeMapper,
                mock(SchedulerWorkflowEdgeMapper.class),
                mock(SchedulerWorkflowVariableMapper.class),
                mock(SchedulerDefinitionValidator.class));
    }

    private static JobMapper jobMapper(Job job) {
        JobMapper mapper = mock(JobMapper.class);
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

    private static Job job(String publishStatus, String executionMode) {
        Job job = new Job();
        job.setId(20L);
        job.setTenantId(2L);
        job.setJobName("dwm-order");
        job.setPublishStatus(publishStatus);
        job.setExecutionMode(executionMode);
        return job;
    }

    private static JobVersion version(String versionName, String imagePublishStatus, String imageUri) {
        JobVersion version = new JobVersion();
        version.setJobId(20L);
        version.setTenantId(2L);
        version.setVersionName(versionName);
        version.setImagePublishStatus(imagePublishStatus);
        version.setImageUri(imageUri);
        return version;
    }
}
