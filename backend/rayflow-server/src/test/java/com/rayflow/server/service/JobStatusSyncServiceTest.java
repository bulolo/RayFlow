package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.rayflow.flink.client.FlinkRestClient;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobExecution;
import com.rayflow.server.model.enums.JobStatus;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.when;

class JobStatusSyncServiceTest {

    @BeforeAll
    static void initializeMybatisMetadata() {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""), Job.class);
    }

    @Test
    void closesRunningExecutionWhenRemoteFlinkJobNoLongerExists() {
        JobMapper jobMapper = mock(JobMapper.class);
        FlinkClusterService clusterService = mock(FlinkClusterService.class);
        JobExecutionService executionService = mock(JobExecutionService.class);
        RayflowFlinkProperties flinkProperties = new RayflowFlinkProperties(
                1, null, 3000, 10000, 10000, null, null, null, null, null);
        JobStatusSyncService service = spy(new JobStatusSyncService(
                jobMapper,
                clusterService,
                executionService,
                mock(K8sOperatorApplicationSubmitter.class),
                mock(JobAlertService.class),
                mock(FlinkJobFailureDiagnosisService.class),
                flinkProperties,
                mock(FlinkSavepointService.class)));
        Job job = new Job();
        job.setId(30L);
        job.setTenantId(2L);
        job.setClusterId(99L);
        job.setCurrentExecutionId(1665L);
        job.setStatus(JobStatus.RUNNING.value());
        job.setFlinkJobId("missing-job-id");
        FlinkCluster cluster = new FlinkCluster();
        cluster.setId(3L);
        cluster.setAddress("http://flink:8081");
        when(jobMapper.selectOne(any())).thenReturn(job);
        JobExecution runtimeReference = new JobExecution();
        runtimeReference.setId(1665L);
        runtimeReference.setJobId(30L);
        runtimeReference.setTenantId(2L);
        when(executionService.getCurrentRuntimeReference(job)).thenReturn(runtimeReference);
        when(executionService.resolveRuntimeClusterId(runtimeReference, 99L)).thenReturn(3L);
        when(jobMapper.update(any(), any())).thenReturn(1);
        when(clusterService.getRequiredForTenant(3L, 2L)).thenReturn(cluster);
        FlinkRestClient restClient = mock(FlinkRestClient.class);
        when(restClient.getJobState("missing-job-id"))
                .thenThrow(new FlinkRestClient.FlinkJobNotFoundException("missing-job-id"));
        doReturn(restClient).when(service).createRestClient(cluster);

        Job result = service.syncJobStatusForTenant(job, 2L);

        assertEquals(JobStatus.FAILED.value(), result.getStatus());
        assertNull(result.getFlinkJobId());
        verify(executionService).syncStatus(
                1665L,
                JobStatus.FAILED.value(),
                "Flink 集群中已找不到运行作业: missing-job-id");
        verify(jobMapper).update(any(), any());
    }

    @Test
    void alertsOnceWhenFlinkReportsRestartingWithoutChangingJobStatus() {
        JobMapper jobMapper = mock(JobMapper.class);
        FlinkClusterService clusterService = mock(FlinkClusterService.class);
        JobExecutionService executionService = mock(JobExecutionService.class);
        JobAlertService alertService = mock(JobAlertService.class);
        RayflowFlinkProperties flinkProperties = new RayflowFlinkProperties(
                1, null, 3000, 10000, 10000, null, null, null, null, null);
        JobStatusSyncService service = spy(new JobStatusSyncService(
                jobMapper,
                clusterService,
                executionService,
                mock(K8sOperatorApplicationSubmitter.class),
                alertService,
                mock(FlinkJobFailureDiagnosisService.class),
                flinkProperties,
                mock(FlinkSavepointService.class)));
        Job job = new Job();
        job.setId(30L);
        job.setTenantId(2L);
        job.setClusterId(3L);
        job.setCurrentExecutionId(1665L);
        job.setStatus(JobStatus.RUNNING.value());
        job.setFlinkJobId("flink-job-1");
        JobExecution execution = new JobExecution();
        execution.setId(1665L);
        execution.setJobId(30L);
        execution.setTenantId(2L);
        execution.setRuntimeClusterId(3L);
        execution.setFlinkJobId("flink-job-1");
        FlinkCluster cluster = new FlinkCluster();
        cluster.setId(3L);
        cluster.setAddress("http://flink:8081");
        when(jobMapper.selectOne(any())).thenReturn(job);
        when(executionService.getCurrentRuntimeReference(job)).thenReturn(execution);
        when(executionService.resolveRuntimeClusterId(execution, 3L)).thenReturn(3L);
        when(clusterService.getRequiredForTenant(3L, 2L)).thenReturn(cluster);
        when(executionService.markRestartingIfChanged(1665L, "task failure")).thenReturn(true);
        FlinkRestClient restClient = mock(FlinkRestClient.class);
        when(restClient.getJobState("flink-job-1")).thenReturn("RESTARTING");
        when(restClient.getJobExceptionLog("flink-job-1")).thenReturn("task failure");
        doReturn(restClient).when(service).createRestClient(cluster);

        Job result = service.syncJobStatusForTenant(job, 2L);

        assertEquals(JobStatus.RUNNING.value(), result.getStatus());
        verify(alertService).notifyRestart(job, 1665L, "RUNNING", "flink-job-1", "task failure");
        verify(executionService, never()).syncStatus(any(), any(), any());
        verify(jobMapper, never()).update(any(), any());
    }
}
