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
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import java.time.Instant;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.when;

class JobStatusSyncServiceTest {

    @ParameterizedTest
    @CsvSource({"REST,FAILED", "REST,FINISHED", "REST,CANCELED", "SQL_GATEWAY,FAILED", "SQL_GATEWAY,FINISHED", "SQL_GATEWAY,CANCELED"})
    void sessionUsesRestJobStateToTriggerTerminalAlertEvenWithGatewayStopped(String submitType, String status) {
        JobMapper mapper = mock(JobMapper.class);
        FlinkClusterService clusters = mock(FlinkClusterService.class);
        JobExecutionService executions = mock(JobExecutionService.class);
        JobAlertService alerts = mock(JobAlertService.class);
        JobStatusSyncService service = spy(new JobStatusSyncService(mapper, clusters, executions,
                mock(K8sOperatorApplicationSubmitter.class), alerts, mock(FlinkJobFailureDiagnosisService.class),
                new RayflowFlinkProperties(1, null, 3000, 10000, 10000, null, null, null, null, null)));
        Job job = new Job();
        job.setId(30L);
        job.setTenantId(2L);
        job.setClusterId(3L);
        job.setCurrentExecutionId(1665L);
        job.setExecutionMode("k8s-session");
        job.setSubmitType(submitType);
        job.setStatus("RUNNING");
        job.setFlinkJobId("session-job");
        FlinkCluster cluster = new FlinkCluster();
        cluster.setId(3L);
        cluster.setClusterType("kubernetes");
        cluster.setDeploymentMode("session");
        cluster.setGatewayStatus("STOPPED");
        cluster.setAddress("http://session:8081");
        when(mapper.selectOne(any())).thenReturn(job);
        when(clusters.getRequiredForTenant(3L, 2L)).thenReturn(cluster);
        when(mapper.update(any(), any())).thenReturn(1);
        FlinkRestClient rest = mock(FlinkRestClient.class);
        when(rest.getJobRuntimeStatus("session-job")).thenReturn(new FlinkRestClient.JobRuntimeStatus(status, 0L));
        doReturn(rest).when(service).createRestClient(cluster);

        assertEquals(status, service.syncJobStatusForTenant(job, 2L).getStatus());
        verify(alerts).notifyStatusChange(job, "RUNNING", status, "session-job", null);
        verify(executions).syncStatus(1665L, status, null);
    }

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
                flinkProperties));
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
        when(restClient.getJobRuntimeStatus("missing-job-id"))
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
                flinkProperties));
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
        when(executionService.markRestartingIfChanged(eq(1665L), eq("task failure"), anyLong())).thenReturn(true);
        FlinkRestClient restClient = mock(FlinkRestClient.class);
        when(restClient.getJobRuntimeStatus("flink-job-1")).thenReturn(new FlinkRestClient.JobRuntimeStatus("RESTARTING", 0L));
        when(restClient.getJobExceptionLog("flink-job-1")).thenReturn("task failure");
        doReturn(restClient).when(service).createRestClient(cluster);

        Job result = service.syncJobStatusForTenant(job, 2L);

        assertEquals(JobStatus.RUNNING.value(), result.getStatus());
        verify(alertService).notifyRestart(job, 1665L, "RUNNING", "flink-job-1", "task failure");
        verify(executionService, never()).syncStatus(any(), any(), any());
        verify(jobMapper, never()).update(any(), any());
    }

    @Test
    void alertsOnRecoveredApplicationIncidentsWithoutChangingJobState() {
        JobMapper mapper = mock(JobMapper.class);
        FlinkClusterService clusters = mock(FlinkClusterService.class);
        JobExecutionService executions = mock(JobExecutionService.class);
        JobAlertService alerts = mock(JobAlertService.class);
        K8sOperatorApplicationSubmitter submitter = mock(K8sOperatorApplicationSubmitter.class);
        JobStatusSyncService service = spy(new JobStatusSyncService(mapper, clusters, executions, submitter, alerts,
                mock(FlinkJobFailureDiagnosisService.class),
                new RayflowFlinkProperties(1, null, 3000, 10000, 10000, null, null, null, null, null)));
        Job job = new Job();
        job.setId(77L);
        job.setTenantId(2L);
        job.setClusterId(3L);
        job.setCurrentExecutionId(17156L);
        job.setStatus("RUNNING");
        job.setFlinkJobId("application-job");
        job.setK8sDeploymentName("application-deployment");
        FlinkCluster cluster = new FlinkCluster();
        cluster.setId(3L);
        cluster.setClusterType("kubernetes");
        cluster.setDeploymentMode("application");
        when(mapper.selectOne(any())).thenReturn(job);
        when(clusters.getRequiredForTenant(3L, 2L)).thenReturn(cluster);
        Instant oomTime = Instant.parse("2026-11-30T07:32:05Z");
        Instant restartTime = Instant.parse("2026-11-30T07:33:00Z");
        var oom = new K8sOperatorApplicationSubmitter.JobManagerOom("jobmanager-pod", oomTime);
        Instant podRestartTime = Instant.parse("2026-11-30T07:32:20Z");
        var podRestart = new K8sOperatorApplicationSubmitter.PodRestart(
                "taskmanager-pod", "taskmanager", 2, "Error", podRestartTime);
        when(submitter.getStatus(cluster, "application-deployment")).thenReturn(
                new K8sOperatorApplicationSubmitter.OperatorStatus(
                        "RUNNING", false, "application-job", null, "{}", oom, List.of(podRestart)));
        doReturn(new JobStatusSyncService.RestartObservation(restartTime.toEpochMilli(), null)).when(service)
                .readK8sRestart(cluster, "application-deployment", "application-job", false, null);
        when(executions.claimKubernetesObservations(17156L, podRestartTime.toEpochMilli())).thenReturn(0L, (Long) null);
        when(executions.claimFlinkRestart(17156L, restartTime.toEpochMilli())).thenReturn(true, false);

        assertEquals("RUNNING", service.syncJobStatusForTenant(job, 2L).getStatus());
        assertEquals("RUNNING", service.syncJobStatusForTenant(job, 2L).getStatus());

        verify(alerts).notifyRuntimeIncident(job, 17156L, "RUNNING", "RUNNING", "application-job",
                "JobManager Pod jobmanager-pod 于 2026-11-30T07:32:05Z 被 OOMKilled。", "JobManager 内存超限告警");
        verify(alerts).notifyRuntimeIncident(job, 17156L, "RUNNING", "RUNNING", "application-job",
                "TaskManager Pod taskmanager-pod 的 Flink 容器发生重启（累计 2 次）。上次终止时间：2026-11-30T07:32:20Z，原因：Error。",
                "Kubernetes Pod 容器重启告警");
        verify(alerts).notifyRuntimeIncident(job, 17156L, "RUNNING", "RUNNING", "application-job",
                "Flink 作业于 2026-11-30T07:33:00Z 进入 RESTARTING。", "Flink 作业重启告警");
        verify(executions, times(2)).syncK8sStatus(17156L, "RUNNING", null, 3L, "{}");
        verify(mapper, never()).update(any(), any());
    }

    @ParameterizedTest
    @ValueSource(strings = {"standalone", "session"})
    void alertsOnRecoveredRestJobWithTheSameStatusRequest(String deploymentMode) {
        JobMapper mapper = mock(JobMapper.class);
        FlinkClusterService clusters = mock(FlinkClusterService.class);
        JobExecutionService executions = mock(JobExecutionService.class);
        JobAlertService alerts = mock(JobAlertService.class);
        JobStatusSyncService service = spy(new JobStatusSyncService(mapper, clusters, executions,
                mock(K8sOperatorApplicationSubmitter.class), alerts, mock(FlinkJobFailureDiagnosisService.class),
                new RayflowFlinkProperties(1, null, 3000, 10000, 10000, null, null, null, null, null)));
        Job job = new Job();
        job.setId(30L);
        job.setTenantId(2L);
        job.setClusterId(3L);
        job.setCurrentExecutionId(1665L);
        job.setStatus("RUNNING");
        job.setFlinkJobId("rest-job");
        FlinkCluster cluster = new FlinkCluster();
        cluster.setId(3L);
        cluster.setClusterType("session".equals(deploymentMode) ? "kubernetes" : "standalone");
        cluster.setDeploymentMode(deploymentMode);
        when(mapper.selectOne(any())).thenReturn(job);
        when(clusters.getRequiredForTenant(3L, 2L)).thenReturn(cluster);
        FlinkRestClient rest = mock(FlinkRestClient.class);
        doReturn(rest).when(service).createRestClient(cluster);
        long restartTime = Instant.parse("2026-11-30T07:33:00Z").toEpochMilli();
        when(rest.getJobRuntimeStatus("rest-job")).thenReturn(new FlinkRestClient.JobRuntimeStatus("RUNNING", restartTime));
        when(executions.claimFlinkRestart(1665L, restartTime)).thenReturn(true, false);

        assertEquals("RUNNING", service.syncJobStatusForTenant(job, 2L).getStatus());
        assertEquals("RUNNING", service.syncJobStatusForTenant(job, 2L).getStatus());

        verify(alerts).notifyRuntimeIncident(job, 1665L, "RUNNING", "RUNNING", "rest-job",
                "Flink 作业于 2026-11-30T07:33:00Z 进入 RESTARTING。", "Flink 作业重启告警");
        verify(rest, times(2)).getJobRuntimeStatus("rest-job");
        verify(executions, times(2)).syncStatus(1665L, "RUNNING", null);
        verify(mapper, never()).update(any(), any());
    }
}
