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
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobExecution;
import com.rayflow.server.model.entity.JobVersion;
import com.rayflow.server.model.enums.FlinkExecutionStatus;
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
    private final ObjectMapper objectMapper;
    private final RayflowFlinkProperties flinkProperties;
    private final RemoteShellExecutionService remoteShellExecutionService;
    private final SchedulerStarRocksSqlService schedulerStarRocksSqlService;
    private final FlinkSavepointService flinkSavepointService;

    @Resource(name = "shellJobTaskExecutor")
    private Executor shellJobExecutor;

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
            updateJobRuntimeState(job, true);
        }
    }

    private void failAsyncSubmission(Long jobId, Long tenantId, JobExecution execution, Exception error) {
        JobExecution currentExecution = jobExecutionService.getById(execution.getId());
        if (currentExecution == null || FlinkExecutionStatus.isTerminal(currentExecution.getStatus())) {
            return;
        }
        jobExecutionService.markFailed(currentExecution, FlinkErrorParser.formatFull(error));
        Job job = getRequiredForTenant(jobId, tenantId);
        if (Objects.equals(job.getCurrentExecutionId(), execution.getId())) {
            job.setStatus(JobStatus.FAILED.value());
            job.setFlinkJobId(null);
            job.setK8sDeploymentName(null);
            updateJobRuntimeState(job, true);
        }
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public Job startJob(Long id) {
        return startJob(id, null);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public Job startJob(Long id, String savepointPath) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        Long operatorId = tenantAccessService.requireCurrentUser().getId();
        Job job = getRequiredForTenantForUpdate(id, tenantId);
        if (!PublishStatus.PUBLISHED.value().equals(job.getPublishStatus())) {
            String message = PublishStatus.UNPUBLISHED.value().equals(job.getPublishStatus())
                    ? "作业还没有发布版本，请先发布后再运行"
                    : "当前作业存在未发布改动，请先发布最新版本后再运行";
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), message);
        }
        JobVersion version = jobVersionService.latestVersionRequired(job.getId(), job.getTenantId());
        return startJob(job, tenantId, version, Map.of(), operatorId, savepointPath);
    }

    /**
     * Creates the durable SUBMITTING execution synchronously, then performs the
     * potentially slow Flink submission off the HTTP request thread.
     */
    @Transactional(noRollbackFor = BusinessException.class)
    public JobExecution startJobAsync(Long id, String savepointPath) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        Long operatorId = tenantAccessService.requireCurrentUser().getId();
        Job job = getRequiredForTenantForUpdate(id, tenantId);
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
        JobExecution execution = jobExecutionService.createSubmitting(
                job.getId(), version.getId(), version.getVersionName(), tenantId, operatorId, job.getClusterId());
        job.setCurrentExecutionId(execution.getId());
        job.setFlinkJobId(null);
        job.setK8sDeploymentName(null);
        job.setStatus(JobStatus.SUBMITTING.value());
        updateJobRuntimeState(job, true);
        Runnable task = () -> {
            try {
                Job current = getRequiredForTenant(id, tenantId);
                JobVersion currentVersion = jobVersionService.getVersionRequired(id, version.getId(), tenantId);
                startJob(current, tenantId, currentVersion, Map.of(), operatorId, savepointPath, execution);
            } catch (Exception e) {
                failAsyncSubmission(id, tenantId, execution, e);
                log.warn("Asynchronous job submission failed: jobId={}, executionId={}, error={}", id, execution.getId(), e.getMessage());
            }
        };
        try {
            if (TransactionSynchronizationManager.isSynchronizationActive()) {
                TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                    @Override public void afterCommit() { dispatchJobSubmission(task, id, execution); }
                });
            } else {
                dispatchJobSubmission(task, id, execution);
            }
        } catch (RuntimeException e) {
            markAsyncSubmissionRejected(job, execution, e);
            throw e;
        }
        return execution;
    }

    private void dispatchJobSubmission(Runnable task, Long jobId, JobExecution execution) {
        try {
            jobSubmitExecutor.execute(task);
        } catch (RejectedExecutionException e) {
            markAsyncSubmissionRejected(getRequired(jobId), execution, e);
        }
    }

    private void markAsyncSubmissionRejected(Job job, JobExecution execution, Exception error) {
        String message = "作业提交队列繁忙，请稍后重试";
        jobExecutionService.markFailed(execution, message);
        job.setStatus(JobStatus.FAILED.value());
        job.setFlinkJobId(null);
        job.setK8sDeploymentName(null);
        updateJobRuntimeState(job, true);
        log.warn("Job submission dispatch rejected: jobId={}, executionId={}", execution.getJobId(), execution.getId(), error);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public Job startJobVersion(Long id, Long versionId) {
        return startJobVersion(id, versionId, null);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public Job startJobVersion(Long id, Long versionId, String savepointPath) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        Long operatorId = tenantAccessService.requireCurrentUser().getId();
        Job job = getRequiredForTenantForUpdate(id, tenantId);
        JobVersion version = jobVersionService.getVersionRequired(job.getId(), versionId, job.getTenantId());
        return startJob(job, tenantId, version, Map.of(), operatorId, savepointPath);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public Job startJobForTenant(Long id, Long tenantId) {
        return startJobForTenant(id, tenantId, Map.of());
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
    public Job startJobForTenant(Long id, Long tenantId, Map<String, String> variableOverrides) {
        return startJobForTenant(id, tenantId, variableOverrides, null);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public Job startJobForTenant(Long id, Long tenantId, Map<String, String> variableOverrides, Long operatorId) {
        Job job = getRequiredForTenantForUpdate(id, tenantId);
        if (!PublishStatus.PUBLISHED.value().equals(job.getPublishStatus())) {
            String message = PublishStatus.UNPUBLISHED.value().equals(job.getPublishStatus())
                    ? "作业还没有发布版本，请先发布后再运行"
                    : "当前作业存在未发布改动，请先发布最新版本后再运行";
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), message);
        }
        JobVersion version = jobVersionService.latestVersionRequired(job.getId(), tenantId);
        return startJob(job, tenantId, version, variableOverrides, operatorId, null);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public Job startLatestPublishedJobForTenant(Long id, Long tenantId, Map<String, String> variableOverrides, Long operatorId) {
        Job job = getRequiredForTenantForUpdate(id, tenantId);
        JobVersion version = jobVersionService.latestVersionRequired(job.getId(), tenantId);
        return startJob(job, tenantId, version, variableOverrides, operatorId, null);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public Job debugJob(Long id) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        Long operatorId = tenantAccessService.requireCurrentUser().getId();
        Job job = getRequiredForTenantForUpdate(id, tenantId);
        // Draft debugging always starts from the saved draft definition. A persisted
        // savepoint belongs to explicit production execution and can make a draft
        // debug fail when its state is unavailable or incompatible.
        return startJob(job, tenantId, null, Map.of(), operatorId, null);
    }

    public void cancelJob(Long id) {
        Long operatorId = tenantAccessService.requireCurrentUser().getId();
        Job job = getRequired(id);
        cancelJob(job, tenantAccessService.requireCurrentTenantId(), operatorId);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public void forceCancelJob(Long id) {
        Long operatorId = tenantAccessService.requireCurrentUser().getId();
        Job job = getRequiredForTenantForUpdate(id, tenantAccessService.requireCurrentTenantId());
        forceCancelJob(job, operatorId);
    }

    public void cancelJobForTenant(Long id, Long tenantId) {
        Job job = getRequiredForTenant(id, tenantId);
        cancelJob(job, tenantId, null);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public Job recoverRuntimeJob(Long id) {
        return recoverRuntimeJob(id, null);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public Job recoverRuntimeJob(Long id, String requestedFlinkJobId) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        Long operatorId = tenantAccessService.requireCurrentUser().getId();
        Job job = getRequiredForTenantForUpdate(id, tenantId);
        JobExecution currentExecution = jobExecutionService.getCurrentRuntimeReference(job);
        Long runtimeClusterId = currentExecution == null ? job.getClusterId()
                : jobExecutionService.resolveRuntimeClusterId(currentExecution, job.getClusterId());
        FlinkCluster cluster = flinkClusterService.getRequiredForTenant(runtimeClusterId, tenantId);
        if (FlinkK8sMode.isSession(cluster)) {
            return recoverSessionRuntimeJob(job, currentExecution, cluster, requestedFlinkJobId, tenantId, operatorId);
        }
        if (!FlinkK8sMode.isApplication(cluster)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "当前只支持恢复 Kubernetes Application 作业的运行实例");
        }

        if (StringUtils.hasText(job.getK8sDeploymentName()) && JobStatus.isActive(job.getStatus())) {
            return jobStatusSyncService.syncJobStatusForTenant(job, tenantId);
        }

        K8sOperatorApplicationSubmitter.OperatorDeployment deployment =
                k8sOperatorApplicationSubmitter.findActiveDeploymentForJob(cluster, job.getId());
        if (deployment == null || !StringUtils.hasText(deployment.name())) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "未找到可关联的运行中 FlinkDeployment");
        }

        JobExecution execution = findReusableRuntimeExecution(job, deployment.name());
        if (execution == null) {
            JobVersion version = latestVersionOrNull(job);
            execution = jobExecutionService.createSubmitting(
                    job.getId(),
                    version == null ? null : version.getId(),
                    version == null ? null : version.getVersionName(),
                    tenantId,
                    operatorId,
                    cluster.getId()
            );
        }
        jobExecutionService.markRunning(execution, deployment.runtimeJobId(), deployment.name());
        jobExecutionService.syncK8sStatus(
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
        return jobMapper.selectById(job.getId());
    }

    private Job recoverSessionRuntimeJob(Job job, JobExecution currentExecution, FlinkCluster cluster,
                                         String requestedFlinkJobId, Long tenantId, Long operatorId) {
        if (!StringUtils.hasText(requestedFlinkJobId)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "K8s Session 恢复必须提供 Flink Job ID");
        }
        String flinkJobId = requestedFlinkJobId.trim();
        if (!flinkJobId.matches("[0-9a-fA-F-]{16,128}")) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink Job ID 格式无效");
        }
        JobExecution alreadyBound = jobExecutionService.findActiveByFlinkJobId(flinkJobId, tenantId);
        if (alreadyBound != null && !job.getId().equals(alreadyBound.getJobId())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "该 Flink Job 已绑定其他 RayFlow 作业，拒绝接管");
        }
        Map<String, Object> detail;
        try {
            detail = new FlinkRestClient(cluster.getAddress(), flinkProperties.restConnectTimeoutMs(), flinkProperties.restReadTimeoutMs()).getJobDetail(flinkJobId);
        } catch (Exception e) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "无法从 Session REST 查询 Flink Job: " + e.getMessage());
        }
        String remoteName = detail == null || detail.get("name") == null ? null : String.valueOf(detail.get("name"));
        if (!job.getJobName().equals(remoteName)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink Job 名称与 RayFlow 作业不匹配，拒绝绑定");
        }
        String state = detail.get("state") == null ? null : JobStatus.normalizeRuntimeState(String.valueOf(detail.get("state")));
        if (!StringUtils.hasText(state)) throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink Job 状态为空，无法恢复");
        if (currentExecution == null) {
            JobVersion version = latestVersionOrNull(job);
            currentExecution = jobExecutionService.createSubmitting(job.getId(), version == null ? null : version.getId(),
                    version == null ? null : version.getVersionName(), tenantId, operatorId, cluster.getId());
        }
        jobExecutionService.markRunning(currentExecution, flinkJobId);
        jobExecutionService.syncStatus(currentExecution.getId(), state, null);
        job.setCurrentExecutionId(currentExecution.getId());
        job.setFlinkJobId(flinkJobId);
        job.setK8sDeploymentName(null);
        job.setStatus(state);
        updateJobRuntimeState(job, false);
        log.info("Recovered K8s Session runtime job: jobId={}, executionId={}, flinkJobId={}, status={}", job.getId(), currentExecution.getId(), flinkJobId, state);
        return jobMapper.selectById(job.getId());
    }

    private Job startJob(
            Job job,
            Long tenantId,
            JobVersion version,
            Map<String, String> variableOverrides,
            Long operatorId,
            String savepointPath) {
        return startJob(job, tenantId, version, variableOverrides, operatorId, savepointPath, null);
    }

    private Job startJob(
            Job job,
            Long tenantId,
            JobVersion version,
            Map<String, String> variableOverrides,
            Long operatorId,
            String savepointPath,
            JobExecution existingExecution) {
        boolean nonFlinkJob = "SHELL".equalsIgnoreCase(job.getJobType()) || "STARROCKS_SQL".equalsIgnoreCase(job.getJobType());
        if (existingExecution == null && !nonFlinkJob && JobStatus.isActive(job.getStatus())) {
            job = jobStatusSyncService.syncJobStatusForTenant(job, tenantId);
        }
        if (existingExecution == null && JobStatus.isStartBlocked(job.getStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "作业当前状态为 " + job.getStatus() + "，请先取消现有运行实例后再启动");
        }
        Job runtimeJob = version == null
                ? runtimeSnapshotBuilder.copyJobForRuntime(job, variableOverrides)
                : runtimeSnapshotBuilder.copyJobForRuntime(jobVersionService.readSnapshot(version, job), variableOverrides);
        if ("SHELL".equalsIgnoreCase(runtimeJob.getJobType())) {
            return startShellJob(job, runtimeJob, tenantId, version, operatorId);
        }
        if ("STARROCKS_SQL".equalsIgnoreCase(runtimeJob.getJobType())) {
            return startStarRocksSqlJob(job, runtimeJob, tenantId, version, operatorId);
        }
        FlinkCluster cluster = flinkClusterService.getRequiredForTenant(runtimeJob.getClusterId(), tenantId);
        if (FlinkK8sMode.isSession(cluster)) cluster = flinkClusterService.lockSessionForSubmission(cluster);
        flinkClusterService.ensureSupportedFlink2Cluster(cluster);
        // Savepoint selection is an execution-time decision and must not mutate the
        // persisted job definition.
        runtimeJob.setSavepointPath(StringUtils.hasText(savepointPath) ? savepointPath.trim() : null);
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
        job.setCurrentExecutionId(execution.getId());
        runtimeSnapshotBuilder.applyRuntimePlaceholders(runtimeJob);
        job.setFlinkJobId(null);
        job.setK8sDeploymentName(null);
        job.setStatus(JobStatus.SUBMITTING.value());
        updateJobRuntimeState(job, true);
        pruneExecutionHistory(job.getId(), tenantId);
        jobExecutionService.attachSubmitPayload(execution, runtimeSnapshotBuilder.buildSubmitPayload(runtimeJob, cluster, version));

        // A user may cancel while this asynchronous submission is waiting in the
        // queue. Do not create a remote Flink job after that cancellation.
        if (existingExecution != null && executionCanceled(execution.getId())) {
            return jobMapper.selectById(job.getId());
        }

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
                jobExecutionService.markTerminal(execution, terminalTrackingId, submissionResult.status(), null);
                jobAlertService.notifyStatusChange(job, previousStatus, submissionResult.status(), terminalTrackingId);
            } else {
                if (k8sApplication) {
                    String deploymentName = submissionResult.trackingId();
                    String runtimeFlinkJobId = k8sOperatorApplicationSubmitter.getRuntimeJobId(cluster, deploymentName);
                    job.setFlinkJobId(runtimeFlinkJobId);
                    job.setK8sDeploymentName(deploymentName);
                    jobExecutionService.markRunning(execution, runtimeFlinkJobId, deploymentName);
                } else {
                    job.setFlinkJobId(submissionResult.trackingId());
                    job.setK8sDeploymentName(null);
                    jobExecutionService.markRunning(execution, submissionResult.trackingId());
                }
                job.setStatus(submissionResult.status());
            }
        } catch (BusinessException e) {
            String previousStatus = job.getStatus();
            String errorLog = FlinkErrorParser.formatFull(e);
            job.setStatus(JobStatus.FAILED.value());
            job.setFlinkJobId(null);
            job.setK8sDeploymentName(null);
            jobExecutionService.markFailed(execution, errorLog);
            updateJobRuntimeState(job, true);
            jobAlertService.notifyStatusChange(job, previousStatus, JobStatus.FAILED.value(), null, errorLog);
            throw e;
        } catch (Exception e) {
            log.error("Failed to start job: {}", e.getMessage());
            String previousStatus = job.getStatus();
            String errorLog = FlinkErrorParser.formatFull(e);
            job.setStatus(JobStatus.FAILED.value());
            job.setFlinkJobId(null);
            job.setK8sDeploymentName(null);
            jobExecutionService.markFailed(execution, errorLog);
            updateJobRuntimeState(job, true);
            jobAlertService.notifyStatusChange(job, previousStatus, JobStatus.FAILED.value(), null, errorLog);
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "启动作业失败: " + FlinkErrorParser.parse(e));
        }

        updateJobRuntimeState(job, false);
        log.info("Job submitted successfully: id={}, name={}, flinkJobId={}, k8sDeploymentName={}, status={}",
                job.getId(), job.getJobName(), job.getFlinkJobId(), job.getK8sDeploymentName(), job.getStatus());
        return job;
    }

    private Job startShellJob(
            Job job,
            Job runtimeJob,
            Long tenantId,
            JobVersion version,
            Long operatorId) {
        JobDefinitionPolicy.normalize(runtimeJob);
        if (runtimeJob.getServerConnectionId() == null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Shell 作业未绑定目标服务器");
        }
        JobExecution execution = jobExecutionService.createSubmitting(
                job.getId(),
                version == null ? null : version.getId(),
                version == null ? null : version.getVersionName(),
                tenantId,
                operatorId == null ? job.getCreatedBy() : operatorId,
                null);
        pruneExecutionHistory(job.getId(), tenantId);
        jobExecutionService.attachSubmitPayload(execution, shellSubmitPayload(runtimeJob, version));
        job.setCurrentExecutionId(execution.getId());
        job.setFlinkJobId(null);
        job.setK8sDeploymentName(null);
        job.setStatus(JobStatus.SUBMITTING.value());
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

    private void dispatchShellExecution(Long jobId, JobExecution execution, Runnable executionTask) {
        try {
            shellJobExecutor.execute(executionTask);
        } catch (RejectedExecutionException e) {
            String message = "Shell 执行器繁忙，任务未能进入运行队列，请稍后重试";
            if (jobExecutionService.markLocalTerminalIfActive(
                    execution, JobStatus.FAILED.value(), message)) {
                updateShellJobStatus(jobId, execution.getId(), JobStatus.FAILED.value());
            }
            log.warn("Shell job dispatch rejected: jobId={}, executionId={}", jobId, execution.getId());
        }
    }

    private Job startStarRocksSqlJob(Job job, Job runtimeJob, Long tenantId, JobVersion version, Long operatorId) {
        JobExecution execution = jobExecutionService.createSubmitting(
                job.getId(), version == null ? null : version.getId(), version == null ? null : version.getVersionName(),
                tenantId, operatorId == null ? job.getCreatedBy() : operatorId, null);
        pruneExecutionHistory(job.getId(), tenantId);
        jobExecutionService.attachSubmitPayload(execution, starRocksSqlSubmitPayload(runtimeJob, version));
        job.setCurrentExecutionId(execution.getId());
        job.setFlinkJobId(null);
        job.setK8sDeploymentName(null);
        job.setStatus(JobStatus.SUBMITTING.value());
        updateJobRuntimeState(job, true);
        Runnable task = () -> executeStarRocksSqlJob(job.getId(), tenantId, execution, runtimeJob);
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override public void afterCommit() { dispatchStarRocksSqlExecution(job.getId(), execution, task); }
            });
        } else {
            dispatchStarRocksSqlExecution(job.getId(), execution, task);
        }
        return job;
    }

    private void dispatchStarRocksSqlExecution(Long jobId, JobExecution execution, Runnable task) {
        try {
            shellJobExecutor.execute(task);
        } catch (RejectedExecutionException e) {
            String message = "StarRocks SQL 执行器繁忙，请稍后重试";
            if (jobExecutionService.markLocalTerminalIfActive(execution, JobStatus.FAILED.value(), message)) {
                updateShellJobStatus(jobId, execution.getId(), JobStatus.FAILED.value());
            }
        }
    }

    private void executeStarRocksSqlJob(Long jobId, Long tenantId, JobExecution execution, Job runtimeJob) {
        try {
            if (!jobExecutionService.markLocalRunningIfSubmitting(execution)) return;
            updateShellJobStatus(jobId, execution.getId(), JobStatus.RUNNING.value());
            var result = schedulerStarRocksSqlService.execute(starRocksJobExecutionKey(execution.getId()), runtimeJob.getStarrocksConnectionId(), tenantId,
                    runtimeJob.getContent(), runtimeJob.getStarrocksExecutionMode(), 0);
            String details = "COMMAND".equals(runtimeJob.getStarrocksExecutionMode())
                    ? "影响行数：" + result.affectedRows()
                    : "返回行数：" + result.rowCount() + "\n" + String.join("\n", result.sampleRows());
            if ("CHECK".equals(runtimeJob.getStarrocksExecutionMode())) {
                var evaluation = SchedulerResultAssertionEvaluator.evaluate(result, runtimeJob.getStarrocksResultAssertions(), runtimeJob.getStarrocksAssertionLogic());
                if (!evaluation.passed()) throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "StarRocks SQL 结果断言失败：" + evaluation.message() + "\n" + details);
                details = "断言通过：" + evaluation.message() + "\n" + details;
            }
            if (!executionCanceled(execution.getId()) && jobExecutionService.markLocalTerminalIfActive(execution, JobStatus.FINISHED.value(), details)) {
                updateShellJobStatus(jobId, execution.getId(), JobStatus.FINISHED.value());
            }
        } catch (Exception e) {
            if (executionCanceled(execution.getId())) return;
            String error = "StarRocks SQL 执行失败：" + (e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage());
            if (jobExecutionService.markLocalTerminalIfActive(execution, JobStatus.FAILED.value(), error)) {
                updateShellJobStatus(jobId, execution.getId(), JobStatus.FAILED.value());
            }
        }
    }

    private String starRocksSqlSubmitPayload(Job runtimeJob, JobVersion version) {
        try {
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("submitter", "STARROCKS_JDBC");
            payload.put("jobType", "STARROCKS_SQL");
            payload.put("starrocksConnectionId", runtimeJob.getStarrocksConnectionId());
            payload.put("executionMode", runtimeJob.getStarrocksExecutionMode());
            payload.put("versionName", version == null ? "草稿" : version.getVersionName());
            return objectMapper.writeValueAsString(payload);
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "StarRocks SQL 运行信息序列化失败");
        }
    }

    private void executeShellJob(
            Long jobId,
            Long tenantId,
            JobExecution execution,
            Job runtimeJob) {
        try {
            if (!jobExecutionService.markLocalRunningIfSubmitting(execution)) {
                return;
            }
            updateShellJobStatus(jobId, execution.getId(), JobStatus.RUNNING.value());
            RemoteShellExecutionService.ShellResult result = remoteShellExecutionService.executeScript(
                    RemoteShellExecutionService.jobExecutionKey(execution.getId()),
                    runtimeJob.getServerConnectionId(), tenantId,
                    runtimeJob.getContent(), runtimeJob.getShellWorkingDirectory(), Map.of(), 0);
            if (executionCanceled(execution.getId())) {
                return;
            }
            String output = shellOutput(result);
            String terminalStatus = result.exitCode() == 0
                    ? JobStatus.FINISHED.value() : JobStatus.FAILED.value();
            if (jobExecutionService.markLocalTerminalIfActive(execution, terminalStatus, output)) {
                updateShellJobStatus(jobId, execution.getId(), terminalStatus);
            }
        } catch (Exception e) {
            if (executionCanceled(execution.getId())) {
                return;
            }
            String error = "远程 Shell 执行失败: " + (e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage());
            if (jobExecutionService.markLocalTerminalIfActive(
                    execution, JobStatus.FAILED.value(), error)) {
                updateShellJobStatus(jobId, execution.getId(), JobStatus.FAILED.value());
            }
            log.warn("Shell job execution failed: jobId={}, executionId={}, error={}", jobId, execution.getId(), e.getMessage());
        }
    }

    private void updateShellJobStatus(Long jobId, Long executionId, String status) {
        Job current = jobMapper.selectById(jobId);
        if (current == null || !Objects.equals(current.getCurrentExecutionId(), executionId)) {
            return;
        }
        String previousStatus = current.getStatus();
        int updated = jobMapper.update(null, new LambdaUpdateWrapper<Job>()
                .eq(Job::getId, jobId)
                .eq(Job::getCurrentExecutionId, executionId)
                .in(Job::getStatus, JobStatus.SUBMITTING.value(), JobStatus.RUNNING.value())
                .set(Job::getStatus, status)
                .set(Job::getFlinkJobId, null)
                .set(Job::getK8sDeploymentName, null));
        if (updated != 1) {
            return;
        }
        current.setStatus(status);
        jobAlertService.notifyStatusChange(current, previousStatus, status, null);
    }

    private boolean executionCanceled(Long executionId) {
        JobExecution current = jobExecutionService.getSummaryById(executionId);
        return current != null && FlinkExecutionStatus.CANCELED.value().equalsIgnoreCase(current.getStatus());
    }

    private String shellSubmitPayload(Job runtimeJob, JobVersion version) {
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

    private JobExecution findReusableRuntimeExecution(Job job, String deploymentName) {
        return jobExecutionService.listSummaryByJob(job.getId(), job.getTenantId(), 20)
                .stream()
                .filter(execution -> deploymentName.equals(execution.getK8sDeploymentName()))
                .filter(execution -> FlinkExecutionStatus.isActive(execution.getStatus()))
                .findFirst()
                .orElse(null);
    }

    private JobVersion latestVersionOrNull(Job job) {
        try {
            return jobVersionService.latestVersionRequired(job.getId(), job.getTenantId());
        } catch (BusinessException e) {
            return null;
        }
    }

    private void cancelJob(Job job, Long tenantId, Long operatorId) {
        JobExecution execution = jobExecutionService.getCurrentRuntimeReference(job);
        if (isShellExecution(execution, job)) {
            cancelShellJob(job, operatorId);
            return;
        }
        if (isStarRocksSqlExecution(execution, job)) {
            cancelStarRocksSqlJob(job, operatorId);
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
        jobExecutionService.syncCanceled(job.getCurrentExecutionId());
        updateJobRuntimeState(job, true);
        jobAlertService.notifyStatusChange(job, previousStatus, JobStatus.CANCELED.value(), canceledFlinkJobId, null, operatorId);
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
        if (isShellExecution(execution, job)) {
            remoteShellExecutionService.cancelExecution(
                    RemoteShellExecutionService.jobExecutionKey(job.getCurrentExecutionId()));
        }
        if (isStarRocksSqlExecution(execution, job)) {
            schedulerStarRocksSqlService.cancelExecution(starRocksJobExecutionKey(job.getCurrentExecutionId()));
        }
        job.setStatus(JobStatus.CANCELED.value());
        job.setFlinkJobId(null);
        job.setK8sDeploymentName(null);
        jobExecutionService.syncCanceled(job.getCurrentExecutionId());
        updateJobRuntimeState(job, true);
        jobAlertService.notifyStatusChange(job, previousStatus, JobStatus.CANCELED.value(), canceledFlinkJobId, null, operatorId);
        log.warn("Job force canceled locally: id={}, flinkJobId={}, k8sDeploymentName={}",
                job.getId(), canceledFlinkJobId, canceledDeploymentName);
    }

    private void cancelShellJob(Job job, Long operatorId) {
        if (!JobStatus.isStartBlocked(job.getStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Shell 作业当前未在运行");
        }
        String previousStatus = job.getStatus();
        job.setStatus(JobStatus.CANCELED.value());
        jobExecutionService.syncCanceled(job.getCurrentExecutionId());
        updateJobRuntimeState(job, true);
        remoteShellExecutionService.cancelExecution(
                RemoteShellExecutionService.jobExecutionKey(job.getCurrentExecutionId()));
        jobAlertService.notifyStatusChange(
                job, previousStatus, JobStatus.CANCELED.value(), null, null, operatorId);
        log.info("Shell job canceled: id={}, executionId={}", job.getId(), job.getCurrentExecutionId());
    }

    private void cancelStarRocksSqlJob(Job job, Long operatorId) {
        if (!JobStatus.isStartBlocked(job.getStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "StarRocks SQL 作业当前未在运行");
        }
        String previousStatus = job.getStatus();
        schedulerStarRocksSqlService.cancelExecution(starRocksJobExecutionKey(job.getCurrentExecutionId()));
        job.setStatus(JobStatus.CANCELED.value());
        jobExecutionService.syncCanceled(job.getCurrentExecutionId());
        updateJobRuntimeState(job, true);
        jobAlertService.notifyStatusChange(job, previousStatus, JobStatus.CANCELED.value(), null, null, operatorId);
    }

    private boolean isShellExecution(JobExecution execution, Job job) {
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

    private boolean isStarRocksSqlExecution(JobExecution execution, Job job) {
        if (execution != null && StringUtils.hasText(execution.getSubmitPayload())) {
            try {
                String runtimeJobType = objectMapper.readTree(execution.getSubmitPayload()).path("jobType").asText();
                if (StringUtils.hasText(runtimeJobType)) return "STARROCKS_SQL".equalsIgnoreCase(runtimeJobType);
            } catch (Exception e) {
                log.warn("Failed to read job type from execution payload: executionId={}, error={}", execution.getId(), e.getMessage());
            }
        }
        return job != null && "STARROCKS_SQL".equalsIgnoreCase(job.getJobType());
    }

    private static String starRocksJobExecutionKey(Long executionId) {
        return executionId == null ? null : "job:" + executionId;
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

    private Job getRequiredForTenantForUpdate(Long id, Long tenantId) {
        Job job = jobMapper.selectOne(new LambdaQueryWrapper<Job>()
                .eq(Job::getId, id)
                .eq(Job::getTenantId, tenantId)
                .last("LIMIT 1 FOR UPDATE"));
        if (job == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return job;
    }

    private void pruneExecutionHistory(Long jobId, Long tenantId) {
        List<JobExecution> prunedExecutions = jobExecutionService.listPrunableByJob(
                jobId, tenantId, systemDefaultsService.jobExecutionRetention(tenantId));
        boolean removedExecution = jobExecutionService.hardDeletePreviouslyHiddenTerminal(jobId, tenantId);
        for (JobExecution execution : prunedExecutions) {
            if (cleanupPrunedK8sExecution(execution, tenantId)
                    && jobExecutionService.hardDeleteTerminal(execution.getId(), jobId, tenantId)) {
                removedExecution = true;
            }
        }
        if (removedExecution) {
            jobVersionService.pruneByRetention(jobId, tenantId);
        }
    }

    private boolean cleanupPrunedK8sExecution(JobExecution execution, Long tenantId) {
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

    private void updateJobRuntimeState(Job job, boolean clearCurrentFlinkJobId) {
        if (job == null || job.getId() == null) {
            return;
        }
        LambdaUpdateWrapper<Job> update = new LambdaUpdateWrapper<Job>()
                .eq(Job::getId, job.getId())
                .set(Job::getStatus, job.getStatus())
                .set(Job::getCurrentExecutionId, job.getCurrentExecutionId())
                .set(Job::getFlinkJobId, clearCurrentFlinkJobId ? null : job.getFlinkJobId())
                .set(Job::getK8sDeploymentName, clearCurrentFlinkJobId ? null : job.getK8sDeploymentName());
        jobMapper.update(null, update);
    }

    private Long resolveExecutionClusterId(JobExecution execution, Long fallbackClusterId) {
        if (execution == null) {
            return fallbackClusterId;
        }
        return jobExecutionService.resolveRuntimeClusterId(execution, fallbackClusterId);
    }

}
