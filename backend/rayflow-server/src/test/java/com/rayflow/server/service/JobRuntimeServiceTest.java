package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.Wrapper;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobExecution;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.JobVersion;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.enums.JobStatus;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
import com.rayflow.server.service.submit.FlinkJobSubmissionResult;
import com.rayflow.server.service.submit.RestFlinkJobSubmitter;
import com.rayflow.server.service.submit.SqlGatewayFlinkJobSubmitter;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;
import java.util.Map;
import java.util.concurrent.Executor;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class JobRuntimeServiceTest {

    @BeforeAll
    static void initMybatisPlusTableInfo() {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""), Job.class);
    }

    private final JobMapper jobMapper = mock(JobMapper.class);
    private final FlinkClusterService flinkClusterService = mock(FlinkClusterService.class);
    private final RestFlinkJobSubmitter restFlinkJobSubmitter = mock(RestFlinkJobSubmitter.class);
    private final SqlGatewayFlinkJobSubmitter sqlGatewayFlinkJobSubmitter = mock(SqlGatewayFlinkJobSubmitter.class);
    private final K8sOperatorApplicationSubmitter k8sOperatorApplicationSubmitter = mock(K8sOperatorApplicationSubmitter.class);
    private final JobRuntimeSnapshotBuilder runtimeSnapshotBuilder = mock(JobRuntimeSnapshotBuilder.class);
    private final JobExecutionService jobExecutionService = mock(JobExecutionService.class);
    private final JobStatusSyncService jobStatusSyncService = mock(JobStatusSyncService.class);
    private final JobAlertService jobAlertService = mock(JobAlertService.class);
    private final JobVersionService jobVersionService = mock(JobVersionService.class);
    private final SystemDefaultsService systemDefaultsService = mock(SystemDefaultsService.class);
    private final JobRuntimeHistoryPruner jobRuntimeHistoryPruner = mock(JobRuntimeHistoryPruner.class);
    private final TenantAccessService tenantAccessService = mock(TenantAccessService.class);
    private final RemoteShellExecutionService remoteShellExecutionService = mock(RemoteShellExecutionService.class);
    private final SchedulerStarRocksSqlService schedulerStarRocksSqlService = mock(SchedulerStarRocksSqlService.class);
    private final ObjectMapper objectMapper = new ObjectMapper();
    private final LocalJobRuntimeService localJobRuntimeService = new LocalJobRuntimeService(
            jobMapper, new JobRuntimeStateStore(jobMapper, jobExecutionService), jobExecutionService, jobRuntimeHistoryPruner, jobAlertService,
            remoteShellExecutionService, schedulerStarRocksSqlService, objectMapper);
    private final JobRuntimeService service = new JobRuntimeService(
            jobMapper,
            new JobRuntimeStateStore(jobMapper, jobExecutionService),
            flinkClusterService,
            tenantAccessService,
            restFlinkJobSubmitter,
            sqlGatewayFlinkJobSubmitter,
            k8sOperatorApplicationSubmitter,
            runtimeSnapshotBuilder,
            jobExecutionService,
            jobStatusSyncService,
            jobAlertService,
            jobVersionService,
            systemDefaultsService,
            jobRuntimeHistoryPruner,
            localJobRuntimeService,
            objectMapper,
            new PaimonStartupPolicy(objectMapper),
            flinkProperties(),
            mock(FlinkSavepointService.class));

    @BeforeEach
    void configureSynchronousShellExecutor() {
        ReflectionTestUtils.setField(localJobRuntimeService, "shellJobExecutor", (Executor) Runnable::run);
    }

    @ParameterizedTest
    @ValueSource(strings = {"SHELL", "STARROCKS_SQL"})
    void startsOneLocalExecutionAndReturnsItsIdFromTheAsyncEntryPoint(String jobType) {
        Job job = new Job();
        job.setId(21L);
        job.setJobType("SQL");
        job.setClusterId(99L);
        job.setStatus(JobStatus.FINISHED.value());
        job.setPublishStatus("PUBLISHED");
        Job published = new Job();
        published.setJobType(jobType);
        published.setServerConnectionId(9L);
        published.setStarrocksConnectionId(19L);
        published.setContent("SELECT 1");
        JobVersion version = new JobVersion();
        version.setId(31L);
        version.setVersionName("V1");
        JobExecution execution = new JobExecution();
        execution.setId(41L);
        when(tenantAccessService.requireCurrentTenantId()).thenReturn(2L);
        User user = new User();
        user.setId(7L);
        when(tenantAccessService.requireCurrentUser()).thenReturn(user);
        when(jobMapper.selectOne(any())).thenReturn(job);
        when(jobVersionService.latestVersionRequired(21L, 2L)).thenReturn(version);
        when(jobVersionService.readSnapshot(version, job)).thenReturn(published);
        when(runtimeSnapshotBuilder.copyJobForRuntime(published, Map.of())).thenReturn(published);
        when(jobExecutionService.createSubmitting(21L, 31L, "V1", 2L, 7L, null)).thenReturn(execution);

        assertSame(execution, service.startJobAsync(21L, null));

        assertEquals(41L, job.getCurrentExecutionId());
        verify(jobExecutionService).createSubmitting(21L, 31L, "V1", 2L, 7L, null);
        verify(jobExecutionService, never()).createSubmitting(21L, 31L, "V1", 2L, 7L, 99L);
        verify(jobExecutionService).markLocalRunningIfSubmitting(execution);
        verifyNoInteractions(flinkClusterService);
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void flinkSubmissionDoesNotOverwriteCancellation(boolean inFlight) {
        var queuedTask = new AtomicReference<Runnable>();
        ReflectionTestUtils.setField(service, "jobSubmitExecutor", (Executor) queuedTask::set);
        Job job = new Job();
        job.setId(21L);
        job.setTenantId(2L);
        job.setJobType("SQL");
        job.setContent("SELECT 1");
        job.setSubmitType("SQL_GATEWAY");
        job.setClusterId(3L);
        job.setStatus(JobStatus.FINISHED.value());
        job.setPublishStatus("PUBLISHED");
        JobVersion version = new JobVersion();
        version.setId(31L);
        version.setVersionName("V1");
        JobExecution execution = new JobExecution();
        execution.setId(41L);
        execution.setJobId(21L);
        execution.setTenantId(2L);
        User user = new User();
        user.setId(7L);
        when(tenantAccessService.requireCurrentTenantId()).thenReturn(2L);
        when(tenantAccessService.requireCurrentUser()).thenReturn(user);
        when(jobMapper.selectOne(any())).thenReturn(job);
        when(jobVersionService.latestVersionRequired(21L, 2L)).thenReturn(version);
        when(jobVersionService.readSnapshot(version, job)).thenReturn(job);
        when(jobVersionService.getVersionRequired(21L, 31L, 2L)).thenReturn(version);
        when(jobExecutionService.createSubmitting(21L, 31L, "V1", 2L, 7L, 3L)).thenReturn(execution);

        assertSame(execution, service.startJobAsync(21L, null));
        if (inFlight) {
            FlinkCluster cluster = new FlinkCluster();
            cluster.setId(3L);
            when(flinkClusterService.getRequiredForTenant(3L, 2L)).thenReturn(cluster);
            when(runtimeSnapshotBuilder.copyJobForRuntime(job, Map.of())).thenReturn(job);
            when(sqlGatewayFlinkJobSubmitter.submit(job, cluster)).thenAnswer(invocation -> {
                job.setStatus(JobStatus.CANCELED.value());
                return FlinkJobSubmissionResult.running("late-flink-job");
            });
        } else {
            job.setStatus(JobStatus.CANCELED.value());
            when(jobExecutionService.isCanceled(41L)).thenReturn(true);
        }
        queuedTask.get().run();

        assertEquals(JobStatus.CANCELED.value(), job.getStatus());
        verify(jobMapper).update(isNull(), any());
        verify(jobExecutionService, never()).markRunning(any(), any());
        verify(jobExecutionService, never()).completeIfSubmitting(any(), any(), any(), any(), any());
        if (inFlight) {
            verify(sqlGatewayFlinkJobSubmitter).submit(any(), any());
        } else {
            verify(jobExecutionService, never()).attachSubmitPayload(any(), any());
            verifyNoInteractions(flinkClusterService, sqlGatewayFlinkJobSubmitter, restFlinkJobSubmitter);
        }
    }

    @Test
    void startsPublishedShellSnapshotWhenCurrentDraftHasChangedToFlink() {
        User user = new User();
        user.setId(7L);
        Job job = new Job();
        job.setId(21L);
        job.setTenantId(2L);
        job.setCreatedBy(7L);
        job.setJobType("SQL");
        job.setStatus(JobStatus.FINISHED.value());
        job.setPublishStatus("PUBLISHED");
        Job runtimeJob = new Job();
        runtimeJob.setId(21L);
        runtimeJob.setTenantId(2L);
        runtimeJob.setJobType("SHELL");
        runtimeJob.setServerConnectionId(9L);
        runtimeJob.setContent("hostname");
        JobVersion version = new JobVersion();
        version.setId(31L);
        version.setVersionName("V1");
        JobExecution execution = new JobExecution();
        execution.setId(41L);
        execution.setJobId(21L);
        execution.setTenantId(2L);
        execution.setStatus("SUBMITTING");

        when(tenantAccessService.requireCurrentTenantId()).thenReturn(2L);
        when(tenantAccessService.requireCurrentUser()).thenReturn(user);
        when(jobMapper.selectOne(any())).thenReturn(job);
        when(jobVersionService.latestVersionRequired(21L, 2L)).thenReturn(version);
        when(jobVersionService.readSnapshot(version, job)).thenReturn(runtimeJob);
        when(runtimeSnapshotBuilder.copyJobForRuntime(runtimeJob, Map.of())).thenReturn(runtimeJob);
        when(jobExecutionService.createSubmitting(21L, 31L, "V1", 2L, 7L, null)).thenReturn(execution);
        when(jobExecutionService.listPrunableByJob(any(), any(), any(Integer.class))).thenReturn(List.of());
        when(jobExecutionService.markLocalRunningIfSubmitting(execution)).thenReturn(true);
        when(jobExecutionService.markLocalTerminalIfActive(
                execution, JobStatus.FINISHED.value(), "worker\n[exit-code] 0")).thenReturn(true);
        when(remoteShellExecutionService.executeScript("job:41", 9L, 2L, "hostname", null, Map.of(), 0))
                .thenReturn(new RemoteShellExecutionService.ShellResult(0, "worker\n", "", false, false));

        Job started = service.startJob(21L);

        assertEquals(JobStatus.SUBMITTING.value(), started.getStatus());
        assertEquals(41L, started.getCurrentExecutionId());
        verify(remoteShellExecutionService).executeScript("job:41", 9L, 2L, "hostname", null, Map.of(), 0);
        verify(jobExecutionService).markLocalTerminalIfActive(
                execution, JobStatus.FINISHED.value(), "worker\n[exit-code] 0");
        verify(flinkClusterService, never()).getRequiredForTenant(any(), any());
    }

    @Test
    void doesNotRunShellCommandWhenExecutionWasCanceledBeforeWorkerStarts() {
        JobExecution execution = new JobExecution();
        execution.setId(41L);
        Job runtimeJob = new Job();
        runtimeJob.setServerConnectionId(9L);
        runtimeJob.setContent("hostname");
        when(jobExecutionService.markLocalRunningIfSubmitting(execution)).thenReturn(false);

        ReflectionTestUtils.invokeMethod(localJobRuntimeService, "executeShellJob", 21L, 2L, execution, runtimeJob);

        verify(remoteShellExecutionService, never()).executeScript(any(), any(), any(), any(), any(), any(), any(Integer.class));
    }

    @Test
    void marksShellExecutionFailedWhenExecutorRejectsDispatch() {
        JobExecution execution = new JobExecution();
        execution.setId(41L);
        Job job = new Job();
        job.setId(21L);
        job.setCurrentExecutionId(41L);
        job.setStatus(JobStatus.SUBMITTING.value());
        ReflectionTestUtils.setField(localJobRuntimeService, "shellJobExecutor", (Executor) task -> {
            throw new RejectedExecutionException("queue full");
        });
        when(jobExecutionService.markLocalTerminalIfActive(
                execution,
                JobStatus.FAILED.value(),
                "Shell 执行器繁忙，任务未能进入运行队列，请稍后重试")).thenReturn(true);
        when(jobMapper.selectById(21L)).thenReturn(job);
        when(jobMapper.update(isNull(), any())).thenReturn(1);

        ReflectionTestUtils.invokeMethod(localJobRuntimeService, "dispatchShellExecution", 21L, execution, (Runnable) () -> { });

        assertEquals(JobStatus.FAILED.value(), job.getStatus());
        verify(jobExecutionService).markLocalTerminalIfActive(
                execution,
                JobStatus.FAILED.value(),
                "Shell 执行器繁忙，任务未能进入运行队列，请稍后重试");
    }

    @Test
    void recoversInterruptedShellJobAfterBackendRestart() {
        Job job = new Job();
        job.setId(21L);
        job.setCurrentExecutionId(41L);
        job.setStatus(JobStatus.RUNNING.value());
        JobExecution execution = new JobExecution();
        execution.setId(41L);
        execution.setJobId(21L);
        execution.setStatus(JobStatus.RUNNING.value());
        when(jobExecutionService.listInterruptedLocalExecutions()).thenReturn(List.of(execution));
        when(jobMapper.selectById(21L)).thenReturn(job);

        service.recoverInterruptedLocalJobs();

        assertEquals(JobStatus.FAILED.value(), job.getStatus());
        verify(jobExecutionService).markFailed(
                execution, "后端服务重启，远程 Shell 执行已中断，请重新运行");
        verify(jobMapper).update(isNull(), any());
    }

    @Test
    void cancelsShellRuntimeFromExecutionSnapshotAfterDraftTypeChanged() {
        User user = new User();
        user.setId(7L);
        Job job = new Job();
        job.setId(21L);
        job.setTenantId(2L);
        job.setJobType("SQL");
        job.setClusterId(3L);
        job.setCurrentExecutionId(41L);
        job.setStatus(JobStatus.RUNNING.value());
        JobExecution execution = new JobExecution();
        execution.setId(41L);
        execution.setJobId(21L);
        execution.setTenantId(2L);
        execution.setSubmitPayload("{\"jobType\":\"SHELL\"}");
        when(tenantAccessService.requireCurrentUser()).thenReturn(user);
        when(tenantAccessService.requireCurrentTenantId()).thenReturn(2L);
        when(jobMapper.selectOne(any())).thenReturn(job);
        when(jobExecutionService.getCurrentRuntimeReference(job)).thenReturn(execution);

        service.cancelJob(21L);

        assertEquals(JobStatus.CANCELED.value(), job.getStatus());
        verify(remoteShellExecutionService).cancelExecution("job:41");
        verify(jobExecutionService).syncCanceled(41L, null);
        verify(flinkClusterService, never()).getRequiredForTenant(any(), any());
    }

    @Test
    void forceCancelClearsLocalRuntimeStateWithoutRemoteCancel() {
        User user = new User();
        user.setId(7L);
        Job job = new Job();
        job.setId(8L);
        job.setTenantId(2L);
        job.setJobName("orders");
        job.setStatus(JobStatus.RUNNING.value());
        job.setClusterId(3L);
        job.setCurrentExecutionId(19L);
        job.setFlinkJobId("flink-1");
        job.setK8sDeploymentName("orders-j8-e19");
        when(tenantAccessService.requireCurrentUser()).thenReturn(user);
        when(tenantAccessService.requireCurrentTenantId()).thenReturn(2L);
        when(jobMapper.selectOne(any())).thenReturn(job);

        service.forceCancelJob(8L);

        assertEquals(JobStatus.CANCELED.value(), job.getStatus());
        assertNull(job.getFlinkJobId());
        assertNull(job.getK8sDeploymentName());
        verify(jobExecutionService).syncCanceled(19L);
        verify(flinkClusterService, never()).getRequiredForTenant(any(), any());
        verify(k8sOperatorApplicationSubmitter, never()).cancel(any(), any());
        verify(jobAlertService).notifyStatusChange(
                job,
                JobStatus.RUNNING.value(),
                JobStatus.CANCELED.value(),
                "flink-1",
                null,
                7L);
        @SuppressWarnings("unchecked")
        ArgumentCaptor<Wrapper<Job>> wrapperCaptor = ArgumentCaptor.forClass(Wrapper.class);
        verify(jobMapper).update(isNull(), wrapperCaptor.capture());
    }

    @Test
    void cancelUsesRunningExecutionClusterAfterDraftRuntimeChanges() {
        User user = new User();
        user.setId(7L);
        Job job = new Job();
        job.setId(8L);
        job.setTenantId(2L);
        job.setStatus(JobStatus.RUNNING.value());
        job.setClusterId(99L);
        job.setCurrentExecutionId(19L);
        job.setFlinkJobId("runtime-flink-id");
        job.setK8sDeploymentName("runtime-deployment");
        JobExecution execution = new JobExecution();
        execution.setId(19L);
        execution.setJobId(8L);
        execution.setTenantId(2L);
        execution.setRuntimeClusterId(3L);
        execution.setFlinkJobId("runtime-flink-id");
        execution.setK8sDeploymentName("runtime-deployment");
        FlinkCluster runtime = new FlinkCluster();
        runtime.setId(3L);
        runtime.setClusterType("kubernetes");
        runtime.setDeploymentMode("application");

        when(tenantAccessService.requireCurrentUser()).thenReturn(user);
        when(tenantAccessService.requireCurrentTenantId()).thenReturn(2L);
        when(jobMapper.selectOne(any())).thenReturn(job);
        when(jobExecutionService.getCurrentRuntimeReference(job)).thenReturn(execution);
        when(jobExecutionService.resolveRuntimeClusterId(execution, 99L)).thenReturn(3L);
        when(flinkClusterService.getRequiredForTenant(3L, 2L)).thenReturn(runtime);

        service.cancelJob(8L);

        verify(k8sOperatorApplicationSubmitter).cancel(runtime, "runtime-deployment");
        verify(jobExecutionService).syncCanceled(19L, null);
        assertEquals(JobStatus.CANCELED.value(), job.getStatus());
    }

    @Test
    void cancelSessionJobOnlyCallsJobRestEndpointAndNeverStopsRuntime() throws Exception {
        var http = com.sun.net.httpserver.HttpServer.create(new java.net.InetSocketAddress("127.0.0.1", 0), 0);
        var requests = new java.util.concurrent.CopyOnWriteArrayList<String>();
        http.createContext("/", exchange -> {
            requests.add(exchange.getRequestURI().toString());
            exchange.sendResponseHeaders(202, -1);
            exchange.close();
        });
        http.start();
        try {
            User user = new User();
            user.setId(7L);
            Job job = new Job();
            job.setId(8L);
            job.setTenantId(2L);
            job.setJobType("SQL");
            job.setExecutionMode("k8s-session");
            job.setStatus(JobStatus.RUNNING.value());
            job.setClusterId(3L);
            job.setFlinkJobId("session-job");
            FlinkCluster runtime = new FlinkCluster();
            runtime.setId(3L);
            runtime.setClusterType("kubernetes");
            runtime.setDeploymentMode("session");
            runtime.setAddress("http://127.0.0.1:" + http.getAddress().getPort());
            when(tenantAccessService.requireCurrentUser()).thenReturn(user);
            when(tenantAccessService.requireCurrentTenantId()).thenReturn(2L);
            when(jobMapper.selectOne(any())).thenReturn(job);
            when(flinkClusterService.getRequiredForTenant(3L, 2L)).thenReturn(runtime);

            service.cancelJob(8L);

            assertEquals(JobStatus.CANCELED.value(), job.getStatus());
            org.junit.jupiter.api.Assertions.assertFalse(requests.isEmpty());
            org.junit.jupiter.api.Assertions.assertTrue(requests.stream().allMatch(path -> path.startsWith("/jobs/session-job")));
            verify(k8sOperatorApplicationSubmitter, never()).cancel(any(), any());
            verify(flinkClusterService, never()).stopSession(any());
            verify(flinkClusterService, never()).deleteCluster(any());
        } finally { http.stop(0); }
    }

    @Test
    void forceCancelSkipsTerminalJob() {
        User user = new User();
        user.setId(7L);
        Job job = new Job();
        job.setId(8L);
        job.setTenantId(2L);
        job.setStatus(JobStatus.FINISHED.value());
        job.setCurrentExecutionId(19L);
        job.setFlinkJobId("flink-1");
        when(tenantAccessService.requireCurrentUser()).thenReturn(user);
        when(tenantAccessService.requireCurrentTenantId()).thenReturn(2L);
        when(jobMapper.selectOne(any())).thenReturn(job);

        service.forceCancelJob(8L);

        assertEquals(JobStatus.FINISHED.value(), job.getStatus());
        verify(jobExecutionService, never()).syncCanceled(any());
        verify(jobMapper, never()).update(any(), any());
        verify(jobAlertService, never()).notifyStatusChange(any(), any(), any(), any(), any(), any());
    }

    private static RayflowFlinkProperties flinkProperties() {
        return new RayflowFlinkProperties(
                1,
                "/tmp/savepoints",
                1000,
                1000,
                1000,
                "",
                new RayflowFlinkProperties.SqlGateway(1000, 1000, 1000),
                new RayflowFlinkProperties.Watcher(5),
                new RayflowFlinkProperties.K8sCleanup(300, 300, 60, 15000, 10000),
                new RayflowFlinkProperties.BuiltinRuntime("http://localhost:8081", "http://localhost:8083", "2.2.1", "flink:2.2.1"));
    }
}
