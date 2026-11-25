package com.rayflow.server.service;

import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobExecution;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class FlinkJobRecoveryServiceTest {

    @Test
    void reusesTheActiveExecutionAndRecoversAgainstItsRuntimeRatherThanTheDraftCluster() {
        JobMapper jobMapper = mock(JobMapper.class);
        FlinkClusterService clusters = mock(FlinkClusterService.class);
        TenantAccessService access = mock(TenantAccessService.class);
        K8sOperatorApplicationSubmitter submitter = mock(K8sOperatorApplicationSubmitter.class);
        JobExecutionService executions = mock(JobExecutionService.class);
        var service = new FlinkJobRecoveryService(jobMapper, new JobRuntimeStateStore(jobMapper, executions), clusters, access,
                submitter, executions, mock(JobStatusSyncService.class), mock(JobVersionService.class),
                new RayflowFlinkProperties(1, "", 1000, 1000, 1000, "", null, null, null, null));
        User user = new User();
        user.setId(7L);
        Job job = new Job();
        job.setId(12L);
        job.setTenantId(2L);
        job.setClusterId(99L);
        job.setStatus("FAILED");
        JobExecution execution = new JobExecution();
        execution.setId(21L);
        execution.setK8sDeploymentName("orders");
        execution.setStatus("RUNNING");
        FlinkCluster runtime = new FlinkCluster();
        runtime.setId(3L);
        runtime.setClusterType("kubernetes");
        runtime.setDeploymentMode("application");
        var deployment = new K8sOperatorApplicationSubmitter.OperatorDeployment(
                "orders", "flink-job-id", "RUNNING", null, "{}");

        when(access.requireCurrentTenantId()).thenReturn(2L);
        when(access.requireCurrentUser()).thenReturn(user);
        when(jobMapper.selectOne(any())).thenReturn(job);
        when(jobMapper.selectById(12L)).thenReturn(job);
        when(executions.getCurrentRuntimeReference(job)).thenReturn(execution);
        when(executions.resolveRuntimeClusterId(execution, 99L)).thenReturn(3L);
        when(clusters.getRequiredForTenant(3L, 2L)).thenReturn(runtime);
        when(submitter.findActiveDeploymentForJob(runtime, 12L)).thenReturn(deployment);
        when(executions.listSummaryByJob(12L, 2L, 20)).thenReturn(List.of(execution));

        assertThat(service.recoverRuntimeJob(12L, null)).isSameAs(job);

        verify(executions).markRunning(execution, "flink-job-id", "orders");
        verify(executions).syncK8sStatus(21L, "RUNNING", null, 3L, "{}");
        verify(executions, never()).createSubmitting(any(), any(), any(), any(), any(), any());
        verify(jobMapper).update(isNull(), any());
        assertThat(job.getCurrentExecutionId()).isEqualTo(21L);
        assertThat(job.getStatus()).isEqualTo("RUNNING");
    }
}
