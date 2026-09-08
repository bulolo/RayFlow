package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.mapper.FlinkJobMapper;
import com.rayflow.server.mapper.FlinkJobVersionMapper;
import com.rayflow.server.mapper.SchedulerWorkflowMapper;
import com.rayflow.server.mapper.SchedulerWorkflowNodeMapper;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJobExecution;
import com.rayflow.server.model.enums.PublishStatus;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertEquals;
import org.mockito.ArgumentCaptor;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class FlinkJobServiceTenantTest {

    @Test
    void updatesDraftDefinitionWhileJobIsRunning() {
        FlinkJobMapper jobMapper = mock(FlinkJobMapper.class);
        FlinkClusterService clusterService = mock(FlinkClusterService.class);
        TenantAccessService tenantAccessService = mock(TenantAccessService.class);
        FlinkJobVersionService versionService = mock(FlinkJobVersionService.class);
        FlinkJobDependencyValidator dependencyValidator = mock(FlinkJobDependencyValidator.class);
        FlinkJobService service = new FlinkJobService(
                clusterService,
                tenantAccessService,
                mock(ProjectAccessService.class),
                mock(K8sOperatorApplicationSubmitter.class),
                mock(FlinkJobExecutionService.class),
                mock(FlinkJobStatusSyncService.class),
                mock(FlinkJobVersionMapper.class),
                versionService,
                mock(SystemDefaultsService.class),
                mock(ImageRegistryConfigService.class),
                mock(NotificationChannelService.class),
                mock(UserService.class),
                dependencyValidator,
                mock(ServerConnectionService.class),
                mock(SchedulerWorkflowMapper.class),
                mock(SchedulerWorkflowNodeMapper.class),
                new ObjectMapper());
        ReflectionTestUtils.setField(service, "baseMapper", jobMapper);

        FlinkJob existing = definition("SELECT 1");
        existing.setId(7L);
        existing.setTenantId(3L);
        existing.setStatus("RUNNING");
        existing.setFlinkJobId("runtime-job-id");
        existing.setCurrentExecutionId(11L);
        FlinkJob next = definition("SELECT 2");
        FlinkCluster cluster = new FlinkCluster();
        cluster.setId(5L);
        cluster.setClusterType("standalone");
        cluster.setDeploymentMode("session");
        cluster.setFlinkVersion("2.2.1");

        when(tenantAccessService.requireCurrentTenantId()).thenReturn(3L);
        when(jobMapper.selectOne(any())).thenReturn(existing);
        when(clusterService.getRequiredForTenant(5L, 3L)).thenReturn(cluster);
        when(versionService.resolvePublishStatusAfterUpdate(existing, next)).thenReturn(PublishStatus.OUTDATED.value());

        service.updateJob(7L, next);

        ArgumentCaptor<FlinkJob> captor = ArgumentCaptor.forClass(FlinkJob.class);
        verify(jobMapper).updateById(captor.capture());
        assertEquals("SELECT 2", captor.getValue().getContent());
        assertEquals("RUNNING", captor.getValue().getStatus());
        assertEquals("runtime-job-id", captor.getValue().getFlinkJobId());
        assertEquals(11L, captor.getValue().getCurrentExecutionId());
    }

    @Test
    void tenantLookupDoesNotRequireRequestTenantContext() {
        FlinkJobMapper jobMapper = mock(FlinkJobMapper.class);
        FlinkJobVersionMapper versionMapper = mock(FlinkJobVersionMapper.class);
        TenantAccessService tenantAccessService = mock(TenantAccessService.class);
        FlinkJobExecutionService executionService = mock(FlinkJobExecutionService.class);
        FlinkJobService service = new FlinkJobService(
                mock(FlinkClusterService.class),
                tenantAccessService,
                mock(ProjectAccessService.class),
                mock(K8sOperatorApplicationSubmitter.class),
                executionService,
                mock(FlinkJobStatusSyncService.class),
                versionMapper,
                mock(FlinkJobVersionService.class),
                mock(SystemDefaultsService.class),
                mock(ImageRegistryConfigService.class),
                mock(NotificationChannelService.class),
                mock(UserService.class),
                mock(FlinkJobDependencyValidator.class),
                mock(ServerConnectionService.class),
                mock(SchedulerWorkflowMapper.class),
                mock(SchedulerWorkflowNodeMapper.class),
                new ObjectMapper());
        ReflectionTestUtils.setField(service, "baseMapper", jobMapper);
        FlinkJob job = new FlinkJob();
        job.setId(7L);
        job.setTenantId(3L);
        job.setStatus("RUNNING");
        job.setCurrentExecutionId(11L);
        FlinkJobExecution execution = new FlinkJobExecution();
        execution.setId(11L);
        execution.setVersionName("V3");
        when(jobMapper.selectOne(any())).thenReturn(job);
        when(versionMapper.selectLatestSummaries(3L, List.of(7L))).thenReturn(List.of());
        when(executionService.listRuntimeVersionReferences(List.of(11L), 3L)).thenReturn(List.of(execution));

        FlinkJob result = service.getRequiredForTenant(7L, 3L);

        assertSame(job, result);
        assertEquals("V3", result.getCurrentRunningVersionName());
        verify(versionMapper).selectLatestSummaries(3L, List.of(7L));
        verify(tenantAccessService, never()).requireCurrentTenantId();
    }

    private static FlinkJob definition(String content) {
        FlinkJob job = new FlinkJob();
        job.setJobName("orders");
        job.setJobType("SQL");
        job.setRuntimeMode("STREAMING");
        job.setSubmitType("SQL_GATEWAY");
        job.setExecutionMode("standalone");
        job.setClusterId(5L);
        job.setContent(content);
        job.setFlinkConfig("{}");
        job.setParallelism(1);
        job.setAlertRule("FAILED");
        return job;
    }
}
