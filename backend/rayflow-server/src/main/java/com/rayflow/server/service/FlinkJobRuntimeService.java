package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.flink.client.FlinkErrorParser;
import com.rayflow.flink.client.FlinkRestClient;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.mapper.FlinkJobMapper;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.FlinkJobExecution;
import com.rayflow.server.model.entity.FlinkJobVersion;
import com.rayflow.server.model.enums.FlinkExecutionStatus;
import com.rayflow.server.model.enums.FlinkJobStatus;
import com.rayflow.server.model.enums.PublishStatus;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
import com.rayflow.server.service.submit.RestFlinkJobSubmitter;
import com.rayflow.server.service.submit.SqlGatewayFlinkJobSubmitter;
import com.rayflow.server.service.submit.FlinkJobSubmissionResult;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.Resource;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.util.StringUtils;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.Executor;
import java.util.concurrent.RejectedExecutionException;

@Slf4j
@Service
@RequiredArgsConstructor
public class FlinkJobRuntimeService {

    private final FlinkJobMapper flinkJobMapper;
    private final FlinkClusterService flinkClusterService;
    private final TenantAccessService tenantAccessService;
    private final ProjectAccessService projectAccessService;
    private final RestFlinkJobSubmitter restFlinkJobSubmitter;
    private final SqlGatewayFlinkJobSubmitter sqlGatewayFlinkJobSubmitter;
    private final K8sOperatorApplicationSubmitter k8sOperatorApplicationSubmitter;
    private final FlinkJobRuntimeSnapshotBuilder runtimeSnapshotBuilder;
    private final FlinkJobExecutionService flinkJobExecutionService;
    private final FlinkJobStatusSyncService flinkJobStatusSyncService;
    private final FlinkJobAlertService flinkJobAlertService;
    private final FlinkJobVersionService flinkJobVersionService;
    private final SystemDefaultsService systemDefaultsService;
    private final ObjectMapper objectMapper;
    private final RayflowFlinkProperties flinkProperties;
    private final RemoteShellExecutionService remoteShellExecutionService;

    @Resource(name = "shellJobTaskExecutor")
    private Executor shellJobExecutor;

    @PostConstruct
    public void recoverInterruptedShellJobs() {
        List<FlinkJobExecution> interrupted = flinkJobExecutionService.listInterruptedShellExecutions();
        for (FlinkJobExecution execution : interrupted) {
            FlinkJob job = flinkJobMapper.selectById(execution.getJobId());
            if (job == null || !Objects.equals(job.getCurrentExecutionId(), execution.getId())) {
                continue;
            }
            String message = "后端服务重启，远程 Shell 执行已中断，请重新运行";
            flinkJobExecutionService.markFailed(execution, message);
            job.setStatus(FlinkJobStatus.FAILED.value());
            updateJobRuntimeState(job, true);
        }
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public FlinkJob startJob(Long id) {
        return startJob(id, null);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public FlinkJob startJob(Long id, String savepointPath) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        Long operatorId = tenantAccessService.requireCurrentUser().getId();
        FlinkJob job = getRequiredForCurrentProjectForUpdate(id, tenantId);
        if (!PublishStatus.PUBLISHED.value().equals(job.getPublishStatus())) {
            String message = PublishStatus.UNPUBLISHED.value().equals(job.getPublishStatus())
                    ? "作业还没有发布版本，请先发布后再运行"
                    : "当前作业存在未发布改动，请先发布最新版本后再运行";
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), message);
        }
        FlinkJobVersion version = flinkJobVersionService.latestVersionRequired(job.getId(), job.getTenantId());
        return startJob(job, tenantId, version, Map.of(), operatorId, savepointPath);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public FlinkJob startJobVersion(Long id, Long versionId) {
        return startJobVersion(id, versionId, null);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public FlinkJob startJobVersion(Long id, Long versionId, String savepointPath) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        Long operatorId = tenantAccessService.requireCurrentUser().getId();
        FlinkJob job = getRequiredForCurrentProjectForUpdate(id, tenantId);
        FlinkJobVersion version = flinkJobVersionService.getVersionRequired(job.getId(), versionId, job.getTenantId());
        return startJob(job, tenantId, version, Map.of(), operatorId, savepointPath);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public FlinkJob startJobForTenant(Long id, Long tenantId) {
        return startJobForTenant(id, tenantId, Map.of());
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public FlinkJob startJobForTenant(Long id, Long tenantId, Map<String, String> variableOverrides) {
        return startJobForTenant(id, tenantId, variableOverrides, null);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public FlinkJob startJobForTenant(Long id, Long tenantId, Map<String, String> variableOverrides, Long operatorId) {
        FlinkJob job = getRequiredForTenantForUpdate(id, tenantId);
        if (!PublishStatus.PUBLISHED.value().equals(job.getPublishStatus())) {
            String message = PublishStatus.UNPUBLISHED.value().equals(job.getPublishStatus())
                    ? "作业还没有发布版本，请先发布后再运行"
                    : "当前作业存在未发布改动，请先发布最新版本后再运行";
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), message);
        }
        FlinkJobVersion version = flinkJobVersionService.latestVersionRequired(job.getId(), tenantId);
        return startJob(job, tenantId, version, variableOverrides, operatorId, null);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public FlinkJob startLatestPublishedJobForTenant(Long id, Long tenantId, Map<String, String> variableOverrides, Long operatorId) {
        FlinkJob job = getRequiredForTenantForUpdate(id, tenantId);
        FlinkJobVersion version = flinkJobVersionService.latestVersionRequired(job.getId(), tenantId);
        return startJob(job, tenantId, version, variableOverrides, operatorId, null);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public FlinkJob debugJob(Long id) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        Long operatorId = tenantAccessService.requireCurrentUser().getId();
        FlinkJob job = getRequiredForCurrentProjectForUpdate(id, tenantId);
        return startJob(job, tenantId, null, Map.of(), operatorId, job.getSavepointPath());
    }

    public void cancelJob(Long id) {
        Long operatorId = tenantAccessService.requireCurrentUser().getId();
        FlinkJob job = getRequired(id);
        cancelJob(job, tenantAccessService.requireCurrentTenantId(), operatorId);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public void forceCancelJob(Long id) {
        Long operatorId = tenantAccessService.requireCurrentUser().getId();
        FlinkJob job = getRequiredForCurrentProjectForUpdate(id, tenantAccessService.requireCurrentTenantId());
        forceCancelJob(job, operatorId);
    }

    public void cancelJobForTenant(Long id, Long tenantId) {
        FlinkJob job = getRequiredForTenant(id, tenantId);
        cancelJob(job, tenantId, null);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public FlinkJob recoverRuntimeJob(Long id) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        Long operatorId = tenantAccessService.requireCurrentUser().getId();
        FlinkJob job = getRequiredForCurrentProjectForUpdate(id, tenantId);
        FlinkJobExecution currentExecution = flinkJobExecutionService.getCurrentRuntimeReference(job);
        Long runtimeClusterId = currentExecution == null ? job.getClusterId()
                : flinkJobExecutionService.resolveRuntimeClusterId(currentExecution, job.getClusterId());
        FlinkCluster cluster = flinkClusterService.getRequiredForTenant(runtimeClusterId, tenantId);
        if (!FlinkK8sMode.isApplication(cluster)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "当前只支持恢复 Kubernetes Application 作业的运行实例");
        }

        if (StringUtils.hasText(job.getK8sDeploymentName()) && FlinkJobStatus.isActive(job.getStatus())) {
            return flinkJobStatusSyncService.syncJobStatusForTenant(job, tenantId);
        }

        K8sOperatorApplicationSubmitter.OperatorDeployment deployment =
                k8sOperatorApplicationSubmitter.findActiveDeploymentForJob(cluster, job.getId());
        if (deployment == null || !StringUtils.hasText(deployment.name())) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "未找到可关联的运行中 FlinkDeployment");
        }

        FlinkJobExecution execution = findReusableRuntimeExecution(job, deployment.name());
        if (execution == null) {
            FlinkJobVersion version = latestVersionOrNull(job);
            execution = flinkJobExecutionService.createSubmitting(
                    job.getId(),
                    version == null ? null : version.getId(),
                    version == null ? null : version.getVersionName(),
                    tenantId,
                    operatorId,
                    cluster.getId(),
                    job.getProjectId()
            );
        }
        flinkJobExecutionService.markRunning(execution, deployment.runtimeJobId(), deployment.name());
        flinkJobExecutionService.syncK8sStatus(
                execution.getId(),
                deployment.status(),
                deployment.errorLog(),
                cluster.getId(),
                deployment.statusSnapshot());

        job.setCurrentExecutionId(execution.getId());
        job.setFlinkJobId(deployment.runtimeJobId());
        job.setK8sDeploymentName(deployment.name());
        job.setStatus(deployment.status());
        updateJobRuntimeState(job, false);
        log.info("Recovered K8s runtime job: jobId={}, executionId={}, deployment={}, status={}",
                job.getId(), execution.getId(), deployment.name(), deployment.status());
        return flinkJobMapper.selectById(job.getId());
    }

    private FlinkJob startJob(
            FlinkJob job,
            Long tenantId,
            FlinkJobVersion version,
            Map<String, String> variableOverrides,
            Long operatorId,
            String savepointPath) {
        if (!"SHELL".equalsIgnoreCase(job.getJobType()) && FlinkJobStatus.isActive(job.getStatus())) {
            job = flinkJobStatusSyncService.syncJobStatusForTenant(job, tenantId);
        }
        if (FlinkJobStatus.isStartBlocked(job.getStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "作业当前状态为 " + job.getStatus() + "，请先取消现有运行实例后再启动");
        }
        FlinkJob runtimeJob = version == null
                ? runtimeSnapshotBuilder.copyJobForRuntime(job, variableOverrides)
                : runtimeSnapshotBuilder.copyJobForRuntime(flinkJobVersionService.readSnapshot(version, job), variableOverrides);
        if ("SHELL".equalsIgnoreCase(runtimeJob.getJobType())) {
            return startShellJob(job, runtimeJob, tenantId, version, operatorId);
        }
        FlinkCluster cluster = flinkClusterService.getRequiredForTenant(runtimeJob.getClusterId(), tenantId);
        flinkClusterService.ensureSupportedFlink2Cluster(cluster);
        // Savepoint selection is an execution-time decision and must not mutate the
        // persisted job definition.
        runtimeJob.setSavepointPath(StringUtils.hasText(savepointPath) ? savepointPath.trim() : null);
        applyCheckpointRetention(runtimeJob, tenantId);
        FlinkJobDefinitionPolicy.normalize(runtimeJob);
        FlinkJobDefinitionPolicy.validateRuntimeCompatibility(runtimeJob, cluster);
        boolean k8sApplication = FlinkK8sMode.isApplication(runtimeJob);
        if (k8sApplication) {
            runtimeSnapshotBuilder.prepareK8sApplicationRuntimeJob(runtimeJob, cluster, version);
        }
        String suspendedDeploymentName = "SUSPENDED".equalsIgnoreCase(job.getStatus())
                ? job.getK8sDeploymentName() : null;
        FlinkJobExecution execution = flinkJobExecutionService.createSubmitting(
                job.getId(),
                version == null ? null : version.getId(),
                version == null ? null : version.getVersionName(),
                tenantId,
                operatorId == null ? job.getCreatedBy() : operatorId,
                cluster.getId(),
                job.getProjectId()
        );
        runtimeJob.setCurrentExecutionId(execution.getId());
        job.setCurrentExecutionId(execution.getId());
        runtimeSnapshotBuilder.applyRuntimePlaceholders(runtimeJob);
        job.setFlinkJobId(null);
        job.setK8sDeploymentName(null);
        job.setStatus(FlinkJobStatus.SUBMITTING.value());
        updateJobRuntimeState(job, true);
        List<FlinkJobExecution> prunedExecutions = flinkJobExecutionService.listPrunableByJob(
                job.getId(), tenantId, systemDefaultsService.jobExecutionRetention(tenantId));
        prunedExecutions.forEach(pruned -> {
            if (cleanupPrunedK8sExecution(pruned, tenantId)) {
                flinkJobExecutionService.removeById(pruned.getId());
            }
        });
        flinkJobExecutionService.attachSubmitPayload(execution, runtimeSnapshotBuilder.buildSubmitPayload(runtimeJob, cluster, version));

        try {
            if (k8sApplication && StringUtils.hasText(suspendedDeploymentName)) {
                k8sOperatorApplicationSubmitter.cleanupForRestart(cluster, suspendedDeploymentName);
            }
            FlinkJobSubmissionResult submissionResult;
            if (k8sApplication) {
                submissionResult = k8sOperatorApplicationSubmitter.submit(runtimeJob, cluster);
            } else if ("SQL_GATEWAY".equalsIgnoreCase(runtimeJob.getSubmitType())) {
                submissionResult = sqlGatewayFlinkJobSubmitter.submit(runtimeJob, cluster);
            } else {
                submissionResult = restFlinkJobSubmitter.submit(runtimeJob, cluster);
            }
            if (submissionResult.terminal()) {
                String previousStatus = job.getStatus();
                job.setFlinkJobId(null);
                job.setK8sDeploymentName(null);
                job.setStatus(submissionResult.status());
                String terminalTrackingId = StringUtils.hasText(submissionResult.runtimeFlinkJobId())
                        ? submissionResult.runtimeFlinkJobId()
                        : submissionResult.trackingId();
                flinkJobExecutionService.markTerminal(execution, terminalTrackingId, submissionResult.status(), null);
                flinkJobAlertService.notifyStatusChange(job, previousStatus, submissionResult.status(), terminalTrackingId);
            } else {
                if (k8sApplication) {
                    String deploymentName = submissionResult.trackingId();
                    String runtimeFlinkJobId = k8sOperatorApplicationSubmitter.getRuntimeJobId(cluster, deploymentName);
                    job.setFlinkJobId(runtimeFlinkJobId);
                    job.setK8sDeploymentName(deploymentName);
                    flinkJobExecutionService.markRunning(execution, runtimeFlinkJobId, deploymentName);
                } else {
                    job.setFlinkJobId(submissionResult.trackingId());
                    job.setK8sDeploymentName(null);
                    flinkJobExecutionService.markRunning(execution, submissionResult.trackingId());
                }
                job.setStatus(submissionResult.status());
            }
        } catch (BusinessException e) {
            String previousStatus = job.getStatus();
            String errorLog = FlinkErrorParser.formatFull(e);
            job.setStatus(FlinkJobStatus.FAILED.value());
            job.setFlinkJobId(null);
            job.setK8sDeploymentName(null);
            flinkJobExecutionService.markFailed(execution, errorLog);
            updateJobRuntimeState(job, true);
            flinkJobAlertService.notifyStatusChange(job, previousStatus, FlinkJobStatus.FAILED.value(), null, errorLog);
            throw e;
        } catch (Exception e) {
            log.error("Failed to start job: {}", e.getMessage());
            String previousStatus = job.getStatus();
            String errorLog = FlinkErrorParser.formatFull(e);
            job.setStatus(FlinkJobStatus.FAILED.value());
            job.setFlinkJobId(null);
            job.setK8sDeploymentName(null);
            flinkJobExecutionService.markFailed(execution, errorLog);
            updateJobRuntimeState(job, true);
            flinkJobAlertService.notifyStatusChange(job, previousStatus, FlinkJobStatus.FAILED.value(), null, errorLog);
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "启动作业失败: " + FlinkErrorParser.parse(e));
        }

        updateJobRuntimeState(job, false);
        log.info("Job submitted successfully: id={}, name={}, flinkJobId={}, k8sDeploymentName={}, status={}",
                job.getId(), job.getJobName(), job.getFlinkJobId(), job.getK8sDeploymentName(), job.getStatus());
        return job;
    }

    private FlinkJob startShellJob(
            FlinkJob job,
            FlinkJob runtimeJob,
            Long tenantId,
            FlinkJobVersion version,
            Long operatorId) {
        FlinkJobDefinitionPolicy.normalize(runtimeJob);
        if (runtimeJob.getServerConnectionId() == null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Shell 作业未绑定目标服务器");
        }
        FlinkJobExecution execution = flinkJobExecutionService.createSubmitting(
                job.getId(),
                version == null ? null : version.getId(),
                version == null ? null : version.getVersionName(),
                tenantId,
                operatorId == null ? job.getCreatedBy() : operatorId,
                null,
                job.getProjectId());
        flinkJobExecutionService.listPrunableByJob(
                        job.getId(), tenantId, systemDefaultsService.jobExecutionRetention(tenantId))
                .forEach(pruned -> flinkJobExecutionService.removeById(pruned.getId()));
        flinkJobExecutionService.attachSubmitPayload(execution, shellSubmitPayload(runtimeJob, version));
        job.setCurrentExecutionId(execution.getId());
        job.setFlinkJobId(null);
        job.setK8sDeploymentName(null);
        job.setStatus(FlinkJobStatus.SUBMITTING.value());
        updateJobRuntimeState(job, true);

        Runnable executionTask = () -> executeShellJob(job.getId(), tenantId, execution, runtimeJob);
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    dispatchShellExecution(job.getId(), execution, executionTask);
                }
            });
        } else {
            dispatchShellExecution(job.getId(), execution, executionTask);
        }
        return job;
    }

    private void dispatchShellExecution(Long jobId, FlinkJobExecution execution, Runnable executionTask) {
        try {
            shellJobExecutor.execute(executionTask);
        } catch (RejectedExecutionException e) {
            String message = "Shell 执行器繁忙，任务未能进入运行队列，请稍后重试";
            if (flinkJobExecutionService.markShellTerminalIfActive(
                    execution, FlinkJobStatus.FAILED.value(), message)) {
                updateShellJobStatus(jobId, execution.getId(), FlinkJobStatus.FAILED.value());
            }
            log.warn("Shell job dispatch rejected: jobId={}, executionId={}", jobId, execution.getId());
        }
    }

    private void executeShellJob(
            Long jobId,
            Long tenantId,
            FlinkJobExecution execution,
            FlinkJob runtimeJob) {
        try {
            if (!flinkJobExecutionService.markShellRunningIfSubmitting(execution)) {
                return;
            }
            updateShellJobStatus(jobId, execution.getId(), FlinkJobStatus.RUNNING.value());
            RemoteShellExecutionService.ShellResult result = remoteShellExecutionService.executeScript(
                    RemoteShellExecutionService.jobExecutionKey(execution.getId()),
                    runtimeJob.getServerConnectionId(), tenantId,
                    runtimeJob.getContent(), runtimeJob.getShellWorkingDirectory(), Map.of(), 0);
            if (executionCanceled(execution.getId())) {
                return;
            }
            String output = shellOutput(result);
            String terminalStatus = result.exitCode() == 0
                    ? FlinkJobStatus.FINISHED.value() : FlinkJobStatus.FAILED.value();
            if (flinkJobExecutionService.markShellTerminalIfActive(execution, terminalStatus, output)) {
                updateShellJobStatus(jobId, execution.getId(), terminalStatus);
            }
        } catch (Exception e) {
            if (executionCanceled(execution.getId())) {
                return;
            }
            String error = "远程 Shell 执行失败: " + (e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage());
            if (flinkJobExecutionService.markShellTerminalIfActive(
                    execution, FlinkJobStatus.FAILED.value(), error)) {
                updateShellJobStatus(jobId, execution.getId(), FlinkJobStatus.FAILED.value());
            }
            log.warn("Shell job execution failed: jobId={}, executionId={}, error={}", jobId, execution.getId(), e.getMessage());
        }
    }

    private void updateShellJobStatus(Long jobId, Long executionId, String status) {
        FlinkJob current = flinkJobMapper.selectById(jobId);
        if (current == null || !Objects.equals(current.getCurrentExecutionId(), executionId)) {
            return;
        }
        String previousStatus = current.getStatus();
        int updated = flinkJobMapper.update(null, new LambdaUpdateWrapper<FlinkJob>()
                .eq(FlinkJob::getId, jobId)
                .eq(FlinkJob::getCurrentExecutionId, executionId)
                .in(FlinkJob::getStatus, FlinkJobStatus.SUBMITTING.value(), FlinkJobStatus.RUNNING.value())
                .set(FlinkJob::getStatus, status)
                .set(FlinkJob::getFlinkJobId, null)
                .set(FlinkJob::getK8sDeploymentName, null));
        if (updated != 1) {
            return;
        }
        current.setStatus(status);
        flinkJobAlertService.notifyStatusChange(current, previousStatus, status, null);
    }

    private boolean executionCanceled(Long executionId) {
        FlinkJobExecution current = flinkJobExecutionService.getSummaryById(executionId);
        return current != null && FlinkExecutionStatus.CANCELED.value().equalsIgnoreCase(current.getStatus());
    }

    private String shellSubmitPayload(FlinkJob runtimeJob, FlinkJobVersion version) {
        try {
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("submitter", "SSH");
            payload.put("jobType", "SHELL");
            payload.put("serverConnectionId", runtimeJob.getServerConnectionId());
            payload.put("shellWorkingDirectory", Objects.toString(runtimeJob.getShellWorkingDirectory(), ""));
            payload.put("versionName", version == null ? "草稿" : version.getVersionName());
            return objectMapper.writeValueAsString(payload);
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Shell 运行信息序列化失败");
        }
    }

    private static String shellOutput(RemoteShellExecutionService.ShellResult result) {
        StringBuilder output = new StringBuilder();
        if (StringUtils.hasText(result.stdout())) {
            output.append(result.stdout());
            if (result.stdoutTruncated()) output.append("\n[stdout 已截断]");
        }
        if (StringUtils.hasText(result.stderr())) {
            if (!output.isEmpty()) output.append("\n");
            output.append("[stderr]\n").append(result.stderr());
            if (result.stderrTruncated()) output.append("\n[stderr 已截断]");
        }
        if (!output.isEmpty() && output.charAt(output.length() - 1) != '\n') output.append('\n');
        output.append("[exit-code] ").append(result.exitCode());
        return output.toString();
    }

    private void applyCheckpointRetention(FlinkJob runtimeJob, Long tenantId) {
        try {
            Map<String, Object> config = StringUtils.hasText(runtimeJob.getFlinkConfig())
                    ? new LinkedHashMap<>(objectMapper.readValue(
                            runtimeJob.getFlinkConfig(), new TypeReference<Map<String, Object>>() {}))
                    : new LinkedHashMap<>();
            config.putIfAbsent("state.checkpoints.num-retained",
                    String.valueOf(systemDefaultsService.checkpointRetention(tenantId)));
            runtimeJob.setFlinkConfig(objectMapper.writeValueAsString(config));
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink 配置 JSON 处理失败: " + e.getMessage());
        }
    }

    private FlinkJobExecution findReusableRuntimeExecution(FlinkJob job, String deploymentName) {
        return flinkJobExecutionService.listSummaryByJob(job.getId(), job.getTenantId(), 20)
                .stream()
                .filter(execution -> deploymentName.equals(execution.getK8sDeploymentName()))
                .filter(execution -> FlinkExecutionStatus.isActive(execution.getStatus()))
                .findFirst()
                .orElse(null);
    }

    private FlinkJobVersion latestVersionOrNull(FlinkJob job) {
        try {
            return flinkJobVersionService.latestVersionRequired(job.getId(), job.getTenantId());
        } catch (BusinessException e) {
            return null;
        }
    }

    private void cancelJob(FlinkJob job, Long tenantId, Long operatorId) {
        FlinkJobExecution execution = flinkJobExecutionService.getCurrentRuntimeReference(job);
        if (isShellExecution(execution, job)) {
            cancelShellJob(job, operatorId);
            return;
        }
        Long runtimeClusterId = execution == null ? job.getClusterId()
                : flinkJobExecutionService.resolveRuntimeClusterId(execution, job.getClusterId());
        FlinkCluster cluster = flinkClusterService.getRequiredForTenant(runtimeClusterId, tenantId);
        boolean k8sApplication = FlinkK8sMode.isApplication(cluster);
        String flinkJobId = execution != null && StringUtils.hasText(execution.getFlinkJobId())
                ? execution.getFlinkJobId() : job.getFlinkJobId();
        String deploymentName = execution != null && StringUtils.hasText(execution.getK8sDeploymentName())
                ? execution.getK8sDeploymentName() : job.getK8sDeploymentName();
        String trackingId = k8sApplication ? deploymentName : flinkJobId;
        if (!StringUtils.hasText(trackingId)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    k8sApplication ? "FlinkDeployment 名称为空，无法取消 K8s 作业" : "Flink Job ID 为空，无法取消运行作业");
        }

        try {
            if (k8sApplication) {
                k8sOperatorApplicationSubmitter.cancel(cluster, trackingId);
            } else {
                new FlinkRestClient(
                        cluster.getAddress(),
                        flinkProperties.restConnectTimeoutMs(),
                        flinkProperties.restReadTimeoutMs()).cancelJob(trackingId);
            }
        } catch (Exception e) {
            log.error("Failed to cancel Flink physical job for trackingId={}: {}", trackingId, e.getMessage());
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "远程 Flink 任务停止失败: " + e.getMessage());
        }

        String previousStatus = job.getStatus();
        String canceledFlinkJobId = flinkJobId;
        String canceledDeploymentName = deploymentName;
        job.setStatus(FlinkJobStatus.CANCELED.value());
        job.setFlinkJobId(null);
        job.setK8sDeploymentName(null);
        flinkJobExecutionService.syncCanceled(job.getCurrentExecutionId());
        updateJobRuntimeState(job, true);
        flinkJobAlertService.notifyStatusChange(job, previousStatus, FlinkJobStatus.CANCELED.value(), canceledFlinkJobId, null, operatorId);
        log.info("Job canceled: id={}, flinkJobId={}, k8sDeploymentName={}", job.getId(), canceledFlinkJobId, canceledDeploymentName);
    }

    private void forceCancelJob(FlinkJob job, Long operatorId) {
        if (!FlinkJobStatus.isActive(job.getStatus())) {
            log.info("Skip force cancel for non-active job: id={}, status={}", job.getId(), job.getStatus());
            return;
        }
        String previousStatus = job.getStatus();
        String canceledFlinkJobId = job.getFlinkJobId();
        String canceledDeploymentName = job.getK8sDeploymentName();
        FlinkJobExecution execution = flinkJobExecutionService.getCurrentRuntimeReference(job);
        if (isShellExecution(execution, job)) {
            remoteShellExecutionService.cancelExecution(
                    RemoteShellExecutionService.jobExecutionKey(job.getCurrentExecutionId()));
        }
        job.setStatus(FlinkJobStatus.CANCELED.value());
        job.setFlinkJobId(null);
        job.setK8sDeploymentName(null);
        flinkJobExecutionService.syncCanceled(job.getCurrentExecutionId());
        updateJobRuntimeState(job, true);
        flinkJobAlertService.notifyStatusChange(job, previousStatus, FlinkJobStatus.CANCELED.value(), canceledFlinkJobId, null, operatorId);
        log.warn("Job force canceled locally: id={}, flinkJobId={}, k8sDeploymentName={}",
                job.getId(), canceledFlinkJobId, canceledDeploymentName);
    }

    private void cancelShellJob(FlinkJob job, Long operatorId) {
        if (!FlinkJobStatus.isStartBlocked(job.getStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Shell 作业当前未在运行");
        }
        String previousStatus = job.getStatus();
        job.setStatus(FlinkJobStatus.CANCELED.value());
        flinkJobExecutionService.syncCanceled(job.getCurrentExecutionId());
        updateJobRuntimeState(job, true);
        remoteShellExecutionService.cancelExecution(
                RemoteShellExecutionService.jobExecutionKey(job.getCurrentExecutionId()));
        flinkJobAlertService.notifyStatusChange(
                job, previousStatus, FlinkJobStatus.CANCELED.value(), null, null, operatorId);
        log.info("Shell job canceled: id={}, executionId={}", job.getId(), job.getCurrentExecutionId());
    }

    private boolean isShellExecution(FlinkJobExecution execution, FlinkJob job) {
        if (execution != null && StringUtils.hasText(execution.getSubmitPayload())) {
            try {
                String runtimeJobType = objectMapper.readTree(execution.getSubmitPayload()).path("jobType").asText();
                if (StringUtils.hasText(runtimeJobType)) {
                    return "SHELL".equalsIgnoreCase(runtimeJobType);
                }
            } catch (Exception e) {
                log.warn("Failed to read job type from execution payload: executionId={}, error={}",
                        execution.getId(), e.getMessage());
            }
        }
        return job != null && "SHELL".equalsIgnoreCase(job.getJobType());
    }

    private FlinkJob getRequired(Long id) {
        FlinkJob job = flinkJobMapper.selectOne(new LambdaQueryWrapper<FlinkJob>()
                .eq(FlinkJob::getId, id)
                .eq(FlinkJob::getTenantId, tenantAccessService.requireCurrentTenantId())
                .eq(FlinkJob::getProjectId, projectAccessService.requireCurrentProjectId())
                .last("LIMIT 1"));
        if (job == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return job;
    }

    private FlinkJob getRequiredForTenant(Long id, Long tenantId) {
        FlinkJob job = flinkJobMapper.selectOne(new LambdaQueryWrapper<FlinkJob>()
                .eq(FlinkJob::getId, id)
                .eq(FlinkJob::getTenantId, tenantId)
                .last("LIMIT 1"));
        if (job == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return job;
    }

    private FlinkJob getRequiredForTenantForUpdate(Long id, Long tenantId) {
        FlinkJob job = flinkJobMapper.selectOne(new LambdaQueryWrapper<FlinkJob>()
                .eq(FlinkJob::getId, id)
                .eq(FlinkJob::getTenantId, tenantId)
                .last("LIMIT 1 FOR UPDATE"));
        if (job == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return job;
    }

    private FlinkJob getRequiredForCurrentProjectForUpdate(Long id, Long tenantId) {
        FlinkJob job = flinkJobMapper.selectOne(new LambdaQueryWrapper<FlinkJob>()
                .eq(FlinkJob::getId, id)
                .eq(FlinkJob::getTenantId, tenantId)
                .eq(FlinkJob::getProjectId, projectAccessService.requireCurrentProjectId())
                .last("LIMIT 1 FOR UPDATE"));
        if (job == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return job;
    }

    private boolean cleanupPrunedK8sExecution(FlinkJobExecution execution, Long tenantId) {
        if (!StringUtils.hasText(execution.getK8sDeploymentName())) {
            return true;
        }
        Long clusterId = resolveExecutionClusterId(execution, null);
        if (clusterId == null) {
            log.warn("Preserving pruned execution without runtime cluster: executionId={}", execution.getId());
            return false;
        }
        try {
            FlinkCluster executionCluster = flinkClusterService.getRequiredForTenant(clusterId, tenantId);
            if (FlinkK8sMode.isApplication(executionCluster)) {
                k8sOperatorApplicationSubmitter.cancel(executionCluster, execution.getK8sDeploymentName());
            }
            return true;
        } catch (Exception e) {
            log.warn("Failed to cleanup pruned K8s execution: executionId={}, error={}", execution.getId(), e.getMessage());
            return false;
        }
    }

    private void updateJobRuntimeState(FlinkJob job, boolean clearCurrentFlinkJobId) {
        if (job == null || job.getId() == null) {
            return;
        }
        LambdaUpdateWrapper<FlinkJob> update = new LambdaUpdateWrapper<FlinkJob>()
                .eq(FlinkJob::getId, job.getId())
                .set(FlinkJob::getStatus, job.getStatus())
                .set(FlinkJob::getCurrentExecutionId, job.getCurrentExecutionId())
                .set(FlinkJob::getFlinkJobId, clearCurrentFlinkJobId ? null : job.getFlinkJobId())
                .set(FlinkJob::getK8sDeploymentName, clearCurrentFlinkJobId ? null : job.getK8sDeploymentName());
        flinkJobMapper.update(null, update);
    }

    private Long resolveExecutionClusterId(FlinkJobExecution execution, Long fallbackClusterId) {
        if (execution == null) {
            return fallbackClusterId;
        }
        return flinkJobExecutionService.resolveRuntimeClusterId(execution, fallbackClusterId);
    }

}
