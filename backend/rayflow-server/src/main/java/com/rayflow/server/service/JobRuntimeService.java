package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.exception.JobSubmissionException;
import com.rayflow.flink.client.FlinkErrorParser;
import com.rayflow.flink.client.FlinkRestClient;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobExecution;
import com.rayflow.server.model.entity.JobVersion;
import com.rayflow.server.model.enums.JobStatus;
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
public class JobRuntimeService {

    private final JobMapper jobMapper;
    private final JobRuntimeStateStore runtimeState;
    private final FlinkClusterService flinkClusterService;
    private final TenantAccessService tenantAccessService;
    private final RestFlinkJobSubmitter restFlinkJobSubmitter;
    private final SqlGatewayFlinkJobSubmitter sqlGatewayFlinkJobSubmitter;
    private final K8sOperatorApplicationSubmitter k8sOperatorApplicationSubmitter;
    private final JobRuntimeSnapshotBuilder runtimeSnapshotBuilder;
    private final JobExecutionService jobExecutionService;
    private final JobStatusSyncService jobStatusSyncService;
    private final JobAlertService jobAlertService;
    private final JobVersionService jobVersionService;
    private final SystemDefaultsService systemDefaultsService;
    private final JobRuntimeHistoryPruner jobRuntimeHistoryPruner;
    private final LocalJobRuntimeService localJobRuntimeService;
    private final ObjectMapper objectMapper;
    private final PaimonStartupPolicy paimonStartupPolicy;
    private final RayflowFlinkProperties flinkProperties;
    private final FlinkSavepointService flinkSavepointService;

    @Resource(name = "jobSubmitTaskExecutor")
    private Executor jobSubmitExecutor;

    @PostConstruct
    public void recoverInterruptedLocalJobs() {
        List<JobExecution> interrupted = jobExecutionService.listInterruptedLocalExecutions();
        for (JobExecution execution : interrupted) {
            Job job = jobMapper.selectById(execution.getJobId());
            if (job == null || !Objects.equals(job.getCurrentExecutionId(), execution.getId())) {
                continue;
            }
            String type = "STARROCKS_SQL".equalsIgnoreCase(job.getJobType()) ? "StarRocks SQL" : "远程 Shell";
            String message = "后端服务重启，" + type + " 执行已中断，请重新运行";
            jobExecutionService.markFailed(execution, message);
            job.setStatus(JobStatus.FAILED.value());
            runtimeState.persistTrackingState(job, true);
        }
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public Job startJob(Long id) {
        return startJob(id, null, null, null, null, null);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public Job startJob(Long id, String savepointPath, String paimonStartupMode, Long paimonStartupTimestampMillis, Long paimonStartupSnapshotId, String paimonStartupOverrides) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        Long operatorId = tenantAccessService.requireCurrentUser().getId();
        Job job = runtimeState.requireForUpdate(id, tenantId);
        if ("FLINK_UDF".equalsIgnoreCase(job.getJobType())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink UDF 不作为独立作业运行，请在 UDF 调试页通过 SQL Gateway 试运行");
        }
        if (!PublishStatus.PUBLISHED.value().equals(job.getPublishStatus())) {
            String message = PublishStatus.UNPUBLISHED.value().equals(job.getPublishStatus())
                    ? "作业还没有发布版本，请先发布后再运行"
                    : "当前作业存在未发布改动，请先发布最新版本后再运行";
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), message);
        }
        JobVersion version = jobVersionService.latestVersionRequired(job.getId(), job.getTenantId());
        var paimonStartup = new PaimonStartupPolicy.Options(
                paimonStartupMode, paimonStartupTimestampMillis, paimonStartupSnapshotId, paimonStartupOverrides);
        return submitJob(job, tenantId, version, Map.of(), operatorId,
                new SubmissionOptions(savepointPath, null, paimonStartup, null));
    }

    /**
     * Creates the durable SUBMITTING execution synchronously, then performs the
     * potentially slow Flink submission off the HTTP request thread.
     */
    @Transactional(noRollbackFor = BusinessException.class)
    public JobExecution startJobAsync(Long id, String savepointPath) {
        return startJobAsync(id, savepointPath, null, null, null, null);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public JobExecution startJobAsync(Long id, String savepointPath, String paimonStartupMode, Long paimonStartupTimestampMillis, Long paimonStartupSnapshotId, String paimonStartupOverrides) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        Long operatorId = tenantAccessService.requireCurrentUser().getId();
        Job job = runtimeState.requireForUpdate(id, tenantId);
        rejectUdfExecution(job);
        if (!PublishStatus.PUBLISHED.value().equals(job.getPublishStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "请先发布最新版本后再运行");
        }
        if (JobStatus.isActive(job.getStatus())) {
            job = jobStatusSyncService.syncJobStatusForTenant(job, tenantId);
        }
        if (JobStatus.isStartBlocked(job.getStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "作业当前状态为 " + job.getStatus() + "，请先取消现有运行实例后再启动");
        }
        JobVersion version = jobVersionService.latestVersionRequired(job.getId(), tenantId);
        Job publishedSnapshot = jobVersionService.readSnapshot(version, job);
        var paimonStartup = new PaimonStartupPolicy.Options(
                paimonStartupMode, paimonStartupTimestampMillis, paimonStartupSnapshotId, paimonStartupOverrides);
        paimonStartupPolicy.validate(publishedSnapshot, savepointPath, paimonStartup);
        if (isLocalJob(publishedSnapshot)) {
            Job runtimeJob = runtimeSnapshotBuilder.copyJobForRuntime(publishedSnapshot, Map.of());
            return startLocalJob(job, runtimeJob, tenantId, version, operatorId);
        }
        JobExecution execution = jobExecutionService.createSubmitting(
                job.getId(), version.getId(), version.getVersionName(), tenantId, operatorId, job.getClusterId());
        job.setCurrentExecutionId(execution.getId());
        job.setFlinkJobId(null);
        job.setK8sDeploymentName(null);
        job.setStatus(JobStatus.SUBMITTING.value());
        runtimeState.persistTrackingState(job, true);
        Runnable task = () -> {
            try {
                Job current = getRequiredForTenant(id, tenantId);
                JobVersion currentVersion = jobVersionService.getVersionRequired(id, version.getId(), tenantId);
                submitJob(current, tenantId, currentVersion, Map.of(), operatorId,
                        new SubmissionOptions(savepointPath, execution, paimonStartup, null));
            } catch (Exception e) {
                String errorLog = FlinkErrorParser.formatFull(e);
                Job failed = runtimeState.failSubmission(execution, errorLog);
                if (failed != null) {
                    jobAlertService.notifyStatusChange(failed, JobStatus.SUBMITTING.value(), JobStatus.FAILED.value(), null, errorLog);
                }
                log.warn("Asynchronous job submission failed: jobId={}, executionId={}, error={}", id, execution.getId(), e.getMessage());
            }
        };
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    dispatchJobSubmission(task, execution);
                }
            });
        } else {
            dispatchJobSubmission(task, execution);
        }
        return execution;
    }

    private void dispatchJobSubmission(Runnable task, JobExecution execution) {
        try {
            jobSubmitExecutor.execute(task);
        } catch (RejectedExecutionException e) {
            runtimeState.failSubmission(execution, "作业提交队列繁忙，请稍后重试");
            log.warn("Job submission dispatch rejected: jobId={}, executionId={}", execution.getJobId(), execution.getId(), e);
        }
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public Job startJobVersion(Long id, Long versionId, String savepointPath) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        Long operatorId = tenantAccessService.requireCurrentUser().getId();
        Job job = runtimeState.requireForUpdate(id, tenantId);
        rejectUdfExecution(job);
        JobVersion version = jobVersionService.getVersionRequired(job.getId(), versionId, job.getTenantId());
        return startJob(job, tenantId, version, Map.of(), operatorId, savepointPath);
    }

    /**
     * Reads the persisted job state and refreshes it from the runtime when the
     * job has an active runtime reference. Used by API-key based integrations
     * that cannot go through the console tenant context.
     */
    public Job getJobStatusForTenant(Long id, Long tenantId) {
        Job job = getRequiredForTenant(id, tenantId);
        if (JobStatus.isActive(job.getStatus())
                && job.getClusterId() != null
                && (StringUtils.hasText(job.getFlinkJobId())
                || StringUtils.hasText(job.getK8sDeploymentName()))) {
            return jobStatusSyncService.syncJobStatusForTenant(job, tenantId);
        }
        return job;
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public Job startJobForTenant(Long id, Long tenantId) {
        Job job = runtimeState.requireForUpdate(id, tenantId);
        rejectUdfExecution(job);
        if (!PublishStatus.PUBLISHED.value().equals(job.getPublishStatus())) {
            String message = PublishStatus.UNPUBLISHED.value().equals(job.getPublishStatus())
                    ? "作业还没有发布版本，请先发布后再运行"
                    : "当前作业存在未发布改动，请先发布最新版本后再运行";
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), message);
        }
        JobVersion version = jobVersionService.latestVersionRequired(job.getId(), tenantId);
        return startJob(job, tenantId, version, Map.of(), null, null);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public Job startLatestPublishedJobForTenant(
            Long id,
            Long tenantId,
            Map<String, String> variableOverrides,
            Long operatorId,
            String triggerType) {
        Job job = runtimeState.requireForUpdate(id, tenantId);
        rejectUdfExecution(job);
        JobVersion version = jobVersionService.latestVersionRequired(job.getId(), tenantId);
        return submitJob(job, tenantId, version, variableOverrides, operatorId,
                new SubmissionOptions(null, null, PaimonStartupPolicy.Options.NONE, triggerType));
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public Job debugJob(Long id) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        Long operatorId = tenantAccessService.requireCurrentUser().getId();
        Job job = runtimeState.requireForUpdate(id, tenantId);
        if ("FLINK_UDF".equalsIgnoreCase(job.getJobType())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink UDF 请在右侧‘试运行’中通过 SQL Gateway 调试");
        }
        // Draft debugging always starts from the saved draft definition. A persisted
        // savepoint belongs to explicit production execution and can make a draft
        // debug fail when its state is unavailable or incompatible.
        return startJob(job, tenantId, null, Map.of(), operatorId, null);
    }

    public void cancelJob(Long id) {
        cancelJob(id, null);
    }

    public void cancelJob(Long id, String reason) {
        Long operatorId = tenantAccessService.requireCurrentUser().getId();
        Job job = getRequired(id);
        cancelJob(job, tenantAccessService.requireCurrentTenantId(), operatorId, reason);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public void forceCancelJob(Long id) {
        Long operatorId = tenantAccessService.requireCurrentUser().getId();
        Job job = runtimeState.requireForUpdate(id, tenantAccessService.requireCurrentTenantId());
        forceCancelJob(job, operatorId);
    }

    public void cancelJobForTenant(Long id, Long tenantId) {
        cancelJobForTenant(id, tenantId, null);
    }

    public void cancelJobForTenant(Long id, Long tenantId, String reason) {
        Job job = getRequiredForTenant(id, tenantId);
        cancelJob(job, tenantId, null, reason);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    private Job startJob(
            Job job,
            Long tenantId,
            JobVersion version,
            Map<String, String> variableOverrides,
            Long operatorId,
            String savepointPath) {
        return submitJob(job, tenantId, version, variableOverrides, operatorId,
                new SubmissionOptions(savepointPath, null, PaimonStartupPolicy.Options.NONE, null));
    }

    private Job submitJob(
            Job job,
            Long tenantId,
            JobVersion version,
            Map<String, String> variableOverrides,
            Long operatorId,
            SubmissionOptions options) {
        JobExecution existingExecution = options.existingExecution();
        String savepointPath = options.savepointPath();
        PaimonStartupPolicy.Options paimonStartup = options.paimonStartup();
        if (existingExecution != null && (!JobStatus.SUBMITTING.is(job.getStatus())
                || !Objects.equals(job.getCurrentExecutionId(), existingExecution.getId())
                || jobExecutionService.isCanceled(existingExecution.getId()))) {
            return job;
        }
        rejectUdfExecution(job);
        if (existingExecution == null && !isLocalJob(job) && JobStatus.isActive(job.getStatus())) {
            job = jobStatusSyncService.syncJobStatusForTenant(job, tenantId);
        }
        if (existingExecution == null && JobStatus.isStartBlocked(job.getStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "作业当前状态为 " + job.getStatus() + "，请先取消现有运行实例后再启动");
        }
        Job runtimeJob = version == null
                ? runtimeSnapshotBuilder.copyJobForRuntime(job, variableOverrides)
                : runtimeSnapshotBuilder.copyJobForRuntime(jobVersionService.readSnapshot(version, job), variableOverrides);
        var tableOverrides = paimonStartupPolicy.validate(runtimeJob, savepointPath, paimonStartup);
        if (isLocalJob(runtimeJob)) {
            startLocalJob(job, runtimeJob, tenantId, version, operatorId);
            return job;
        }
        FlinkCluster cluster = flinkClusterService.getRequiredForTenant(runtimeJob.getClusterId(), tenantId);
        if (FlinkK8sMode.isSession(cluster)) cluster = flinkClusterService.lockSessionForSubmission(cluster);
        flinkClusterService.ensureSupportedFlink2Cluster(cluster);
        // Savepoint selection is an execution-time decision and must not mutate the
        // persisted job definition.
        runtimeJob.setSavepointPath(StringUtils.hasText(savepointPath) ? savepointPath.trim() : null);
        paimonStartupPolicy.applySqlSettings(runtimeJob, paimonStartup, tableOverrides);
        applyCheckpointRetention(runtimeJob, tenantId);
        JobDefinitionPolicy.normalize(runtimeJob);
        JobDefinitionPolicy.validateRuntimeCompatibility(runtimeJob, cluster);
        if (FlinkK8sMode.isSession(cluster)) {
            // Revalidate version snapshots as well as newly saved definitions.
            JobDefinitionPolicy.validateResourceConfigOwnership(runtimeJob, objectMapper);
            if ("SQL_GATEWAY".equals(runtimeJob.getSubmitType()) && !"RUNNING".equals(cluster.getGatewayStatus())) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "K8s Session SQL Gateway 尚未就绪，请在 Flink 运行时中启动或检查 Gateway");
            }
        }
        boolean k8sApplication = FlinkK8sMode.isApplication(runtimeJob);
        if (k8sApplication) {
            runtimeSnapshotBuilder.prepareK8sApplicationRuntimeJob(runtimeJob, cluster, version);
        }
        paimonStartupPolicy.applyRunnerArguments(runtimeJob, paimonStartup);
        String suspendedDeploymentName = "SUSPENDED".equalsIgnoreCase(job.getStatus())
                ? job.getK8sDeploymentName() : null;
        JobExecution execution = existingExecution != null ? existingExecution : jobExecutionService.createSubmitting(
                job.getId(),
                version == null ? null : version.getId(),
                version == null ? null : version.getVersionName(),
                tenantId,
                operatorId == null ? job.getCreatedBy() : operatorId,
                cluster.getId()
        );
        runtimeJob.setCurrentExecutionId(execution.getId());
        runtimeSnapshotBuilder.applyRuntimePlaceholders(runtimeJob);
        if (existingExecution == null) {
            job.setCurrentExecutionId(execution.getId());
            job.setFlinkJobId(null);
            job.setK8sDeploymentName(null);
            job.setStatus(JobStatus.SUBMITTING.value());
            runtimeState.persistTrackingState(job, true);
        }
        jobRuntimeHistoryPruner.prune(job.getId(), tenantId);
        jobExecutionService.attachSubmitPayload(execution,
                runtimeSnapshotBuilder.buildSubmitPayload(runtimeJob, cluster, version, paimonStartup.tableOverridesJson(), options.triggerType()));

        // Cancellation can also happen while preparing the submission.
        if (existingExecution != null && jobExecutionService.isCanceled(execution.getId())) {
            return jobMapper.selectById(job.getId());
        }

        FlinkJobSubmissionResult submissionResult;
        try {
            if (k8sApplication && StringUtils.hasText(suspendedDeploymentName)) {
                k8sOperatorApplicationSubmitter.cleanupForRestart(cluster, suspendedDeploymentName);
            }
            if (k8sApplication) {
                submissionResult = k8sOperatorApplicationSubmitter.submit(runtimeJob, cluster);
            } else if ("SQL_GATEWAY".equalsIgnoreCase(runtimeJob.getSubmitType())) {
                submissionResult = sqlGatewayFlinkJobSubmitter.submit(runtimeJob, cluster);
            } else {
                submissionResult = restFlinkJobSubmitter.submit(runtimeJob, cluster);
            }
        } catch (BusinessException e) {
            if (existingExecution == null) {
                recordSubmissionFailure(job, execution, e);
                throw new JobSubmissionException(e, execution.getId());
            }
            throw e;
        } catch (Exception e) {
            log.error("Failed to start job: {}", e.getMessage());
            BusinessException failure = new BusinessException(
                    ResultCode.BAD_REQUEST.getCode(), "启动作业失败: " + FlinkErrorParser.parse(e), e);
            if (existingExecution == null) {
                recordSubmissionFailure(job, execution, e);
                throw new JobSubmissionException(failure, execution.getId());
            }
            throw failure;
        }

        boolean terminal = submissionResult.terminal();
        String deploymentName = k8sApplication && !terminal ? submissionResult.trackingId() : null;
        String flinkJobId = deploymentName != null
                ? k8sOperatorApplicationSubmitter.getRuntimeJobId(cluster, deploymentName)
                : terminal && StringUtils.hasText(submissionResult.runtimeFlinkJobId())
                        ? submissionResult.runtimeFlinkJobId() : submissionResult.trackingId();
        String status = submissionResult.status();
        if (existingExecution != null) {
            Job updated = runtimeState.completeSubmission(execution, status, flinkJobId, deploymentName);
            if (updated == null) {
                log.info("Ignoring late Flink submission result: jobId={}, executionId={}, trackingId={}",
                        job.getId(), execution.getId(), submissionResult.trackingId());
                return jobMapper.selectById(job.getId());
            }
            if (terminal) jobAlertService.notifyStatusChange(updated, JobStatus.SUBMITTING.value(), status, flinkJobId);
            return updated;
        }

        String previousStatus = job.getStatus();
        job.setFlinkJobId(terminal ? null : flinkJobId);
        job.setK8sDeploymentName(deploymentName);
        job.setStatus(status);
        if (terminal) {
            jobExecutionService.markTerminal(execution, flinkJobId, status, null);
            jobAlertService.notifyStatusChange(job, previousStatus, status, flinkJobId);
        } else if (k8sApplication) {
            jobExecutionService.markRunning(execution, flinkJobId, deploymentName);
        } else {
            jobExecutionService.markRunning(execution, flinkJobId);
        }
        runtimeState.persistTrackingState(job, false);
        log.info("Job submitted successfully: id={}, name={}, flinkJobId={}, k8sDeploymentName={}, status={}",
                job.getId(), job.getJobName(), job.getFlinkJobId(), job.getK8sDeploymentName(), job.getStatus());
        return job;
    }

    private void recordSubmissionFailure(Job job, JobExecution execution, Exception failure) {
        String errorLog = FlinkErrorParser.formatFull(failure);
        String previousStatus = job.getStatus();
        job.setStatus(JobStatus.FAILED.value());
        job.setFlinkJobId(null);
        job.setK8sDeploymentName(null);
        jobExecutionService.markFailed(execution, errorLog);
        runtimeState.persistTrackingState(job, true);
        jobAlertService.notifyStatusChange(job, previousStatus, JobStatus.FAILED.value(), null, errorLog);
    }

    private static boolean isLocalJob(Job job) {
        return "SHELL".equalsIgnoreCase(job.getJobType()) || "STARROCKS_SQL".equalsIgnoreCase(job.getJobType());
    }

    private JobExecution startLocalJob(Job job, Job runtimeJob, Long tenantId, JobVersion version, Long operatorId) {
        return "SHELL".equalsIgnoreCase(runtimeJob.getJobType())
                ? localJobRuntimeService.startShellJob(job, runtimeJob, tenantId, version, operatorId)
                : localJobRuntimeService.startStarRocksSqlJob(job, runtimeJob, tenantId, version, operatorId);
    }

    private static void rejectUdfExecution(Job job) {
        if (job != null && "FLINK_UDF".equalsIgnoreCase(job.getJobType())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "Flink UDF 不能作为独立作业运行，请在 UDF 编辑器中通过 SQL Gateway 试运行");
        }
    }

    private void applyCheckpointRetention(Job runtimeJob, Long tenantId) {
        try {
            Map<String, Object> config = StringUtils.hasText(runtimeJob.getFlinkConfig())
                    ? new LinkedHashMap<>(objectMapper.readValue(
                            runtimeJob.getFlinkConfig(), new TypeReference<Map<String, Object>>() {}))
                    : new LinkedHashMap<>();
            normalizeCheckpointRetention(config, systemDefaultsService.checkpointRetention(tenantId));
            runtimeJob.setFlinkConfig(objectMapper.writeValueAsString(config));
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink 配置 JSON 处理失败: " + e.getMessage());
        }
    }

    static void normalizeCheckpointRetention(Map<String, Object> config, int defaultRetention) {
        Object legacy = config.remove("state.checkpoints.num-retained");
        config.putIfAbsent("execution.checkpointing.num-retained",
                legacy == null ? String.valueOf(defaultRetention) : legacy);
    }

    private void cancelJob(Job job, Long tenantId, Long operatorId, String reason) {
        JobExecution execution = jobExecutionService.getCurrentRuntimeReference(job);
        if (localJobRuntimeService.isShellExecution(execution, job)) {
            localJobRuntimeService.cancelShellJob(job, operatorId, reason);
            return;
        }
        if (localJobRuntimeService.isStarRocksSqlExecution(execution, job)) {
            localJobRuntimeService.cancelStarRocksSqlJob(job, operatorId, reason);
            return;
        }
        flinkSavepointService.captureCheckpoints(job);
        Long runtimeClusterId = execution == null ? job.getClusterId()
                : jobExecutionService.resolveRuntimeClusterId(execution, job.getClusterId());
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
        job.setStatus(JobStatus.CANCELED.value());
        job.setFlinkJobId(null);
        job.setK8sDeploymentName(null);
        jobExecutionService.syncCanceled(job.getCurrentExecutionId(), reason);
        runtimeState.persistTrackingState(job, true);
        jobAlertService.notifyStatusChange(job, previousStatus, JobStatus.CANCELED.value(), canceledFlinkJobId, reason, operatorId);
        log.info("Job canceled: id={}, flinkJobId={}, k8sDeploymentName={}", job.getId(), canceledFlinkJobId, canceledDeploymentName);
    }

    private void forceCancelJob(Job job, Long operatorId) {
        if (!JobStatus.isActive(job.getStatus())) {
            log.info("Skip force cancel for non-active job: id={}, status={}", job.getId(), job.getStatus());
            return;
        }
        String previousStatus = job.getStatus();
        String canceledFlinkJobId = job.getFlinkJobId();
        String canceledDeploymentName = job.getK8sDeploymentName();
        JobExecution execution = jobExecutionService.getCurrentRuntimeReference(job);
        localJobRuntimeService.cancelUnderlyingExecution(execution, job);
        job.setStatus(JobStatus.CANCELED.value());
        job.setFlinkJobId(null);
        job.setK8sDeploymentName(null);
        jobExecutionService.syncCanceled(job.getCurrentExecutionId());
        runtimeState.persistTrackingState(job, true);
        jobAlertService.notifyStatusChange(job, previousStatus, JobStatus.CANCELED.value(), canceledFlinkJobId, null, operatorId);
        log.warn("Job force canceled locally: id={}, flinkJobId={}, k8sDeploymentName={}",
                job.getId(), canceledFlinkJobId, canceledDeploymentName);
    }

    private Job getRequired(Long id) {
        Job job = jobMapper.selectOne(new LambdaQueryWrapper<Job>()
                .eq(Job::getId, id)
                .eq(Job::getTenantId, tenantAccessService.requireCurrentTenantId())
                .last("LIMIT 1"));
        if (job == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return job;
    }

    private Job getRequiredForTenant(Long id, Long tenantId) {
        Job job = jobMapper.selectOne(new LambdaQueryWrapper<Job>()
                .eq(Job::getId, id)
                .eq(Job::getTenantId, tenantId)
                .last("LIMIT 1"));
        if (job == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return job;
    }

    private record SubmissionOptions(
            String savepointPath,
            JobExecution existingExecution,
            PaimonStartupPolicy.Options paimonStartup,
            String triggerType) {
    }
}
