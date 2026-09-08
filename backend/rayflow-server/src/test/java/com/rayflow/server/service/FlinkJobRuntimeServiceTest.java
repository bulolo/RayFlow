package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.Wrapper;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.mapper.FlinkJobMapper;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.FlinkJobExecution;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJobVersion;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.enums.FlinkJobStatus;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
import com.rayflow.server.service.submit.RestFlinkJobSubmitter;
import com.rayflow.server.service.submit.SqlGatewayFlinkJobSubmitter;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;
import java.util.Map;
import java.util.concurrent.Executor;
import java.util.concurrent.RejectedExecutionException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class FlinkJobRuntimeServiceTest {

    @BeforeAll
    static void initMybatisPlusTableInfo() {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""), FlinkJob.class);
    }

    private final FlinkJobMapper flinkJobMapper = mock(FlinkJobMapper.class);
    private final FlinkClusterService flinkClusterService = mock(FlinkClusterService.class);
    private final RestFlinkJobSubmitter restFlinkJobSubmitter = mock(RestFlinkJobSubmitter.class);
    private final SqlGatewayFlinkJobSubmitter sqlGatewayFlinkJobSubmitter = mock(SqlGatewayFlinkJobSubmitter.class);
    private final K8sOperatorApplicationSubmitter k8sOperatorApplicationSubmitter = mock(K8sOperatorApplicationSubmitter.class);
    private final FlinkJobRuntimeSnapshotBuilder runtimeSnapshotBuilder = mock(FlinkJobRuntimeSnapshotBuilder.class);
    private final FlinkJobExecutionService flinkJobExecutionService = mock(FlinkJobExecutionService.class);
    private final FlinkJobStatusSyncService flinkJobStatusSyncService = mock(FlinkJobStatusSyncService.class);
    private final FlinkJobAlertService flinkJobAlertService = mock(FlinkJobAlertService.class);
    private final FlinkJobVersionService flinkJobVersionService = mock(FlinkJobVersionService.class);
    private final SystemDefaultsService systemDefaultsService = mock(SystemDefaultsService.class);
    private final TenantAccessService tenantAccessService = mock(TenantAccessService.class);
    private final ProjectAccessService projectAccessService = mock(ProjectAccessService.class);
    private final RemoteShellExecutionService remoteShellExecutionService = mock(RemoteShellExecutionService.class);
    private final FlinkJobRuntimeService service = new FlinkJobRuntimeService(
            flinkJobMapper,
            flinkClusterService,
            tenantAccessService,
            projectAccessService,
            restFlinkJobSubmitter,
            sqlGatewayFlinkJobSubmitter,
            k8sOperatorApplicationSubmitter,
            runtimeSnapshotBuilder,
            flinkJobExecutionService,
            flinkJobStatusSyncService,
            flinkJobAlertService,
            flinkJobVersionService,
            systemDefaultsService,
            new ObjectMapper(),
            flinkProperties(),
            remoteShellExecutionService);

    @BeforeEach
    void configureSynchronousShellExecutor() {
        ReflectionTestUtils.setField(service, "shellJobExecutor", (Executor) Runnable::run);
    }

    @Test
    void startsPublishedShellSnapshotWhenCurrentDraftHasChangedToFlink() {
        User user = new User();
        user.setId(7L);
        FlinkJob job = new FlinkJob();
        job.setId(21L);
        job.setTenantId(2L);
        job.setCreatedBy(7L);
        job.setJobType("SQL");
        job.setStatus(FlinkJobStatus.FINISHED.value());
        job.setPublishStatus("PUBLISHED");
        FlinkJob runtimeJob = new FlinkJob();
        runtimeJob.setId(21L);
        runtimeJob.setTenantId(2L);
        runtimeJob.setJobType("SHELL");
        runtimeJob.setServerConnectionId(9L);
        runtimeJob.setContent("hostname");
        FlinkJobVersion version = new FlinkJobVersion();
        version.setId(31L);
        version.setVersionName("V1");
        FlinkJobExecution execution = new FlinkJobExecution();
        execution.setId(41L);
        execution.setJobId(21L);
        execution.setTenantId(2L);
        execution.setStatus("SUBMITTING");

        when(tenantAccessService.requireCurrentTenantId()).thenReturn(2L);
        when(tenantAccessService.requireCurrentUser()).thenReturn(user);
        when(flinkJobMapper.selectOne(any())).thenReturn(job);
        when(flinkJobVersionService.latestVersionRequired(21L, 2L)).thenReturn(version);
        when(flinkJobVersionService.readSnapshot(version, job)).thenReturn(runtimeJob);
        when(runtimeSnapshotBuilder.copyJobForRuntime(runtimeJob, Map.of())).thenReturn(runtimeJob);
        when(flinkJobExecutionService.createSubmitting(21L, 31L, "V1", 2L, 7L, null, null)).thenReturn(execution);
        when(flinkJobExecutionService.listPrunableByJob(any(), any(), any(Integer.class))).thenReturn(List.of());
        when(flinkJobExecutionService.markShellRunningIfSubmitting(execution)).thenReturn(true);
        when(flinkJobExecutionService.markShellTerminalIfActive(
                execution, FlinkJobStatus.FINISHED.value(), "worker\n[exit-code] 0")).thenReturn(true);
        when(remoteShellExecutionService.executeScript("job:41", 9L, 2L, "hostname", null, Map.of(), 0))
                .thenReturn(new RemoteShellExecutionService.ShellResult(0, "worker\n", "", false, false));

        FlinkJob started = service.startJob(21L);

        assertEquals(FlinkJobStatus.SUBMITTING.value(), started.getStatus());
        assertEquals(41L, started.getCurrentExecutionId());
        verify(remoteShellExecutionService).executeScript("job:41", 9L, 2L, "hostname", null, Map.of(), 0);
        verify(flinkJobExecutionService).markShellTerminalIfActive(
                execution, FlinkJobStatus.FINISHED.value(), "worker\n[exit-code] 0");
        verify(flinkClusterService, never()).getRequiredForTenant(any(), any());
    }

    @Test
    void doesNotRunShellCommandWhenExecutionWasCanceledBeforeWorkerStarts() {
        FlinkJobExecution execution = new FlinkJobExecution();
        execution.setId(41L);
        FlinkJob runtimeJob = new FlinkJob();
        runtimeJob.setServerConnectionId(9L);
        runtimeJob.setContent("hostname");
        when(flinkJobExecutionService.markShellRunningIfSubmitting(execution)).thenReturn(false);

        ReflectionTestUtils.invokeMethod(service, "executeShellJob", 21L, 2L, execution, runtimeJob);

        verify(remoteShellExecutionService, never()).executeScript(any(), any(), any(), any(), any(), any(), any(Integer.class));
    }

    @Test
    void marksShellExecutionFailedWhenExecutorRejectsDispatch() {
        FlinkJobExecution execution = new FlinkJobExecution();
        execution.setId(41L);
        FlinkJob job = new FlinkJob();
        job.setId(21L);
        job.setCurrentExecutionId(41L);
        job.setStatus(FlinkJobStatus.SUBMITTING.value());
        ReflectionTestUtils.setField(service, "shellJobExecutor", (Executor) task -> {
            throw new RejectedExecutionException("queue full");
        });
        when(flinkJobExecutionService.markShellTerminalIfActive(
                execution,
                FlinkJobStatus.FAILED.value(),
                "Shell 执行器繁忙，任务未能进入运行队列，请稍后重试")).thenReturn(true);
        when(flinkJobMapper.selectById(21L)).thenReturn(job);
        when(flinkJobMapper.update(isNull(), any())).thenReturn(1);

        ReflectionTestUtils.invokeMethod(service, "dispatchShellExecution", 21L, execution, (Runnable) () -> { });

        assertEquals(FlinkJobStatus.FAILED.value(), job.getStatus());
        verify(flinkJobExecutionService).markShellTerminalIfActive(
                execution,
                FlinkJobStatus.FAILED.value(),
                "Shell 执行器繁忙，任务未能进入运行队列，请稍后重试");
    }

    @Test
    void recoversInterruptedShellJobAfterBackendRestart() {
        FlinkJob job = new FlinkJob();
        job.setId(21L);
        job.setCurrentExecutionId(41L);
        job.setStatus(FlinkJobStatus.RUNNING.value());
        FlinkJobExecution execution = new FlinkJobExecution();
        execution.setId(41L);
        execution.setJobId(21L);
        execution.setStatus(FlinkJobStatus.RUNNING.value());
        when(flinkJobExecutionService.listInterruptedShellExecutions()).thenReturn(List.of(execution));
        when(flinkJobMapper.selectById(21L)).thenReturn(job);

        service.recoverInterruptedShellJobs();

        assertEquals(FlinkJobStatus.FAILED.value(), job.getStatus());
        verify(flinkJobExecutionService).markFailed(
                execution, "后端服务重启，远程 Shell 执行已中断，请重新运行");
        verify(flinkJobMapper).update(isNull(), any());
    }

    @Test
    void cancelsShellRuntimeFromExecutionSnapshotAfterDraftTypeChanged() {
        User user = new User();
        user.setId(7L);
        FlinkJob job = new FlinkJob();
        job.setId(21L);
        job.setTenantId(2L);
        job.setJobType("SQL");
        job.setClusterId(3L);
        job.setCurrentExecutionId(41L);
        job.setStatus(FlinkJobStatus.RUNNING.value());
        FlinkJobExecution execution = new FlinkJobExecution();
        execution.setId(41L);
        execution.setJobId(21L);
        execution.setTenantId(2L);
        execution.setSubmitPayload("{\"jobType\":\"SHELL\"}");
        when(tenantAccessService.requireCurrentUser()).thenReturn(user);
        when(tenantAccessService.requireCurrentTenantId()).thenReturn(2L);
        when(flinkJobMapper.selectOne(any())).thenReturn(job);
        when(flinkJobExecutionService.getCurrentRuntimeReference(job)).thenReturn(execution);

        service.cancelJob(21L);

        assertEquals(FlinkJobStatus.CANCELED.value(), job.getStatus());
        verify(remoteShellExecutionService).cancelExecution("job:41");
        verify(flinkJobExecutionService).syncCanceled(41L);
        verify(flinkClusterService, never()).getRequiredForTenant(any(), any());
    }

    @Test
    void forceCancelClearsLocalRuntimeStateWithoutRemoteCancel() {
        User user = new User();
        user.setId(7L);
        FlinkJob job = new FlinkJob();
        job.setId(8L);
        job.setTenantId(2L);
        job.setJobName("orders");
        job.setStatus(FlinkJobStatus.RUNNING.value());
        job.setClusterId(3L);
        job.setCurrentExecutionId(19L);
        job.setFlinkJobId("flink-1");
        job.setK8sDeploymentName("orders-j8-e19");
        when(tenantAccessService.requireCurrentUser()).thenReturn(user);
        when(tenantAccessService.requireCurrentTenantId()).thenReturn(2L);
        when(flinkJobMapper.selectOne(any())).thenReturn(job);

        service.forceCancelJob(8L);

        assertEquals(FlinkJobStatus.CANCELED.value(), job.getStatus());
        assertNull(job.getFlinkJobId());
        assertNull(job.getK8sDeploymentName());
        verify(flinkJobExecutionService).syncCanceled(19L);
        verify(flinkClusterService, never()).getRequiredForTenant(any(), any());
        verify(k8sOperatorApplicationSubmitter, never()).cancel(any(), any());
        verify(flinkJobAlertService).notifyStatusChange(
                job,
                FlinkJobStatus.RUNNING.value(),
                FlinkJobStatus.CANCELED.value(),
                "flink-1",
                null,
                7L);
        @SuppressWarnings("unchecked")
        ArgumentCaptor<Wrapper<FlinkJob>> wrapperCaptor = ArgumentCaptor.forClass(Wrapper.class);
        verify(flinkJobMapper).update(isNull(), wrapperCaptor.capture());
    }

    @Test
    void cancelUsesRunningExecutionClusterAfterDraftRuntimeChanges() {
        User user = new User();
        user.setId(7L);
        FlinkJob job = new FlinkJob();
        job.setId(8L);
        job.setTenantId(2L);
        job.setStatus(FlinkJobStatus.RUNNING.value());
        job.setClusterId(99L);
        job.setCurrentExecutionId(19L);
        job.setFlinkJobId("runtime-flink-id");
        job.setK8sDeploymentName("runtime-deployment");
        FlinkJobExecution execution = new FlinkJobExecution();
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
        when(flinkJobMapper.selectOne(any())).thenReturn(job);
        when(flinkJobExecutionService.getCurrentRuntimeReference(job)).thenReturn(execution);
        when(flinkJobExecutionService.resolveRuntimeClusterId(execution, 99L)).thenReturn(3L);
        when(flinkClusterService.getRequiredForTenant(3L, 2L)).thenReturn(runtime);

        service.cancelJob(8L);

        verify(k8sOperatorApplicationSubmitter).cancel(runtime, "runtime-deployment");
        verify(flinkJobExecutionService).syncCanceled(19L);
        assertEquals(FlinkJobStatus.CANCELED.value(), job.getStatus());
    }

    @Test
    void forceCancelSkipsTerminalJob() {
        User user = new User();
        user.setId(7L);
        FlinkJob job = new FlinkJob();
        job.setId(8L);
        job.setTenantId(2L);
        job.setStatus(FlinkJobStatus.FINISHED.value());
        job.setCurrentExecutionId(19L);
        job.setFlinkJobId("flink-1");
        when(tenantAccessService.requireCurrentUser()).thenReturn(user);
        when(tenantAccessService.requireCurrentTenantId()).thenReturn(2L);
        when(flinkJobMapper.selectOne(any())).thenReturn(job);

        service.forceCancelJob(8L);

        assertEquals(FlinkJobStatus.FINISHED.value(), job.getStatus());
        verify(flinkJobExecutionService, never()).syncCanceled(any());
        verify(flinkJobMapper, never()).update(any(), any());
        verify(flinkJobAlertService, never()).notifyStatusChange(any(), any(), any(), any(), any(), any());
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
