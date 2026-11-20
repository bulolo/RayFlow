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
import com.rayflow.server.service.submit.FlinkSqlLineageExtractor;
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
    private final JobRuntimeHistoryPruner jobRuntimeHistoryPruner;
    private final LocalJobRuntimeService localJobRuntimeService;
    private final ObjectMapper objectMapper;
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
        return startJob(id, savepointPath, null);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public Job startJob(Long id, String savepointPath, Long paimonStartupTimestampMillis) {
        return startJob(id, savepointPath, paimonStartupTimestampMillis == null ? null : "from-timestamp", paimonStartupTimestampMillis, null);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public Job startJob(Long id, String savepointPath, String paimonStartupMode, Long paimonStartupTimestampMillis, Long paimonStartupSnapshotId) {
        return startJob(id, savepointPath, paimonStartupMode, paimonStartupTimestampMillis, paimonStartupSnapshotId, null);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public Job startJob(Long id, String savepointPath, String paimonStartupMode, Long paimonStartupTimestampMillis, Long paimonStartupSnapshotId, String paimonStartupOverrides) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        Long operatorId = tenantAccessService.requireCurrentUser().getId();
        Job job = getRequiredForTenantForUpdate(id, tenantId);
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
        return startJob(job, tenantId, version, Map.of(), operatorId, savepointPath, null, paimonStartupMode, paimonStartupTimestampMillis, paimonStartupSnapshotId, paimonStartupOverrides);
    }

    /**
     * Creates the durable SUBMITTING execution synchronously, then performs the
     * potentially slow Flink submission off the HTTP request thread.
     */
    @Transactional(noRollbackFor = BusinessException.class)
    public JobExecution startJobAsync(Long id, String savepointPath) {
        return startJobAsync(id, savepointPath, null);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public JobExecution startJobAsync(Long id, String savepointPath, Long paimonStartupTimestampMillis) {
        return startJobAsync(id, savepointPath, paimonStartupTimestampMillis == null ? null : "from-timestamp", paimonStartupTimestampMillis, null);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public JobExecution startJobAsync(Long id, String savepointPath, String paimonStartupMode, Long paimonStartupTimestampMillis, Long paimonStartupSnapshotId) {
        return startJobAsync(id, savepointPath, paimonStartupMode, paimonStartupTimestampMillis, paimonStartupSnapshotId, null);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public JobExecution startJobAsync(Long id, String savepointPath, String paimonStartupMode, Long paimonStartupTimestampMillis, Long paimonStartupSnapshotId, String paimonStartupOverrides) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        Long operatorId = tenantAccessService.requireCurrentUser().getId();
        Job job = getRequiredForTenantForUpdate(id, tenantId);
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
        validatePaimonStartupOverride(publishedSnapshot, savepointPath, paimonStartupMode,
                paimonStartupTimestampMillis, paimonStartupSnapshotId, paimonStartupOverrides);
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
                startJob(current, tenantId, currentVersion, Map.of(), operatorId, savepointPath, execution, paimonStartupMode, paimonStartupTimestampMillis, paimonStartupSnapshotId, paimonStartupOverrides);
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
        rejectUdfExecution(job);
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
        rejectUdfExecution(job);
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
        return startLatestPublishedJobForTenant(id, tenantId, variableOverrides, operatorId, null);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public Job startLatestPublishedJobForTenant(
            Long id,
            Long tenantId,
            Map<String, String> variableOverrides,
            Long operatorId,
            String triggerType) {
        Job job = getRequiredForTenantForUpdate(id, tenantId);
        rejectUdfExecution(job);
        JobVersion version = jobVersionService.latestVersionRequired(job.getId(), tenantId);
        return startJob(job, tenantId, version, variableOverrides, operatorId, null,
                null, null, null, null, null, triggerType);
    }

    @Transactional(noRollbackFor = BusinessException.class)
    public Job debugJob(Long id) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        Long operatorId = tenantAccessService.requireCurrentUser().getId();
        Job job = getRequiredForTenantForUpdate(id, tenantId);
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
        Job job = getRequiredForTenantForUpdate(id, tenantAccessService.requireCurrentTenantId());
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
        return startJob(job, tenantId, version, variableOverrides, operatorId, savepointPath, null, null, null, null, null);
    }

    private Job startJob(
            Job job,
            Long tenantId,
            JobVersion version,
            Map<String, String> variableOverrides,
            Long operatorId,
            String savepointPath,
            JobExecution existingExecution) {
        return startJob(job, tenantId, version, variableOverrides, operatorId, savepointPath, existingExecution, null, null, null, null);
    }

    private Job startJob(
            Job job,
            Long tenantId,
            JobVersion version,
            Map<String, String> variableOverrides,
            Long operatorId,
            String savepointPath,
            JobExecution existingExecution,
            String paimonStartupMode,
            Long paimonStartupTimestampMillis,
            Long paimonStartupSnapshotId,
            String paimonStartupOverrides) {
        return startJob(job, tenantId, version, variableOverrides, operatorId, savepointPath, existingExecution,
                paimonStartupMode, paimonStartupTimestampMillis, paimonStartupSnapshotId, paimonStartupOverrides, null);
    }

    private Job startJob(
            Job job,
            Long tenantId,
            JobVersion version,
            Map<String, String> variableOverrides,
            Long operatorId,
            String savepointPath,
            JobExecution existingExecution,
            String paimonStartupMode,
            Long paimonStartupTimestampMillis,
            Long paimonStartupSnapshotId,
            String paimonStartupOverrides,
            String triggerType) {
        rejectUdfExecution(job);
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
        validatePaimonStartupOverride(runtimeJob, savepointPath, paimonStartupMode, paimonStartupTimestampMillis, paimonStartupSnapshotId, paimonStartupOverrides);
        if ("SHELL".equalsIgnoreCase(runtimeJob.getJobType())) {
            return localJobRuntimeService.startShellJob(job, runtimeJob, tenantId, version, operatorId);
        }
        if ("STARROCKS_SQL".equalsIgnoreCase(runtimeJob.getJobType())) {
            return localJobRuntimeService.startStarRocksSqlJob(job, runtimeJob, tenantId, version, operatorId);
        }
        FlinkCluster cluster = flinkClusterService.getRequiredForTenant(runtimeJob.getClusterId(), tenantId);
        if (FlinkK8sMode.isSession(cluster)) cluster = flinkClusterService.lockSessionForSubmission(cluster);
        flinkClusterService.ensureSupportedFlink2Cluster(cluster);
        // Savepoint selection is an execution-time decision and must not mutate the
        // persisted job definition.
        runtimeJob.setSavepointPath(StringUtils.hasText(savepointPath) ? savepointPath.trim() : null);
        applyPaimonStartupOverride(runtimeJob, paimonStartupMode, paimonStartupTimestampMillis, paimonStartupSnapshotId);
        applyPaimonTableStartupOverrides(runtimeJob, paimonStartupOverrides);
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
        if (paimonStartupMode != null && !paimonStartupMode.isBlank() && !"default".equalsIgnoreCase(paimonStartupMode.trim())
                && "SQL".equalsIgnoreCase(runtimeJob.getJobType())
                && !"SQL_GATEWAY".equalsIgnoreCase(runtimeJob.getSubmitType())) {
            runtimeJob.setArgs(appendRunnerArgument(runtimeJob.getArgs(), "--paimon-startup-mode", paimonStartupMode));
            if (paimonStartupTimestampMillis != null) runtimeJob.setArgs(appendRunnerArgument(runtimeJob.getArgs(), "--paimon-startup-timestamp-millis", paimonStartupTimestampMillis));
            if (paimonStartupSnapshotId != null) runtimeJob.setArgs(appendRunnerArgument(runtimeJob.getArgs(), "--paimon-startup-snapshot-id", paimonStartupSnapshotId));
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
        jobRuntimeHistoryPruner.prune(job.getId(), tenantId);
        jobExecutionService.attachSubmitPayload(execution,
                runtimeSnapshotBuilder.buildSubmitPayload(runtimeJob, cluster, version, paimonStartupOverrides, triggerType));

        // A user may cancel while this asynchronous submission is waiting in the
        // queue. Do not create a remote Flink job after that cancellation.
        if (existingExecution != null && jobExecutionService.isCanceled(execution.getId())) {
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
        updateJobRuntimeState(job, true);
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
        updateJobRuntimeState(job, true);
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

    private void validatePaimonStartupOverride(Job job, String savepointPath, String mode, Long timestampMillis, Long snapshotId, String tableOverridesJson) {
        List<PaimonTableStartupOverride> tableOverrides = parsePaimonTableStartupOverrides(tableOverridesJson);
        if (!tableOverrides.isEmpty()) {
            if (StringUtils.hasText(mode)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "不能同时设置作业级时间戳和表级 Paimon 启动模式");
            }
            if (!"SQL".equalsIgnoreCase(job.getJobType())) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Paimon 启动模式目前仅支持 Flink SQL 作业");
            }
            if (StringUtils.hasText(savepointPath)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "不能同时选择 Savepoint 恢复和 Paimon 启动模式");
            }
            java.util.Set<String> paimonSources = FlinkSqlLineageExtractor.extract(job.getContent()).stream()
                    .filter(edge -> "Paimon".equalsIgnoreCase(edge.sourceType())
                            || edge.sourceTable().toLowerCase(java.util.Locale.ROOT).startsWith("paimon."))
                    .map(edge -> edge.sourceTable().toLowerCase(java.util.Locale.ROOT))
                    .collect(java.util.stream.Collectors.toSet());
            for (PaimonTableStartupOverride override : tableOverrides) {
                if (!paimonSources.contains(override.table().toLowerCase(java.util.Locale.ROOT))) {
                    throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "未在作业 SQL 中识别到 Paimon 源表：" + override.table());
                }
            }
        }
        if (!StringUtils.hasText(mode)) {
            if (timestampMillis != null || snapshotId != null) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "选择 Paimon 启动模式后才能设置时间戳或 Snapshot ID");
            }
            return;
        }
        String normalizedMode = mode.trim().toLowerCase(java.util.Locale.ROOT);
        if (!java.util.Set.of("default", "latest-full", "latest", "from-timestamp", "from-snapshot", "from-snapshot-full").contains(normalizedMode)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "不支持的 Paimon 启动模式");
        }
        if ("from-timestamp".equals(normalizedMode) && timestampMillis == null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "from-timestamp 模式需要提供时间戳");
        }
        if (!"from-timestamp".equals(normalizedMode) && timestampMillis != null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "只有 from-timestamp 模式可以设置时间戳");
        }
        if (timestampMillis != null && timestampMillis < 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Paimon 启动时间戳不能早于 Unix 纪元");
        }
        if (("from-snapshot".equals(normalizedMode) || "from-snapshot-full".equals(normalizedMode))
                && (snapshotId == null || snapshotId < 1)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), normalizedMode + " 模式需要有效的 Snapshot ID");
        }
        if (snapshotId != null && snapshotId < 1) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Snapshot ID 必须大于 0");
        }
        if (!"from-snapshot".equals(normalizedMode) && !"from-snapshot-full".equals(normalizedMode) && snapshotId != null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "只有 from-snapshot 和 from-snapshot-full 模式可以设置 Snapshot ID");
        }
        if (!"SQL".equalsIgnoreCase(job.getJobType())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Paimon 启动模式目前仅支持 Flink SQL 作业");
        }
        if (StringUtils.hasText(savepointPath)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "不能同时选择 Savepoint 恢复和 Paimon 启动模式");
        }
    }

    private void applyPaimonStartupOverride(Job job, String mode, Long timestampMillis, Long snapshotId) {
        if (!StringUtils.hasText(mode) || "default".equalsIgnoreCase(mode.trim()) || !"SQL".equalsIgnoreCase(job.getJobType())
                || !"SQL_GATEWAY".equalsIgnoreCase(job.getSubmitType())) return;
        String normalizedMode = mode.trim().toLowerCase(java.util.Locale.ROOT);
        StringBuilder override = new StringBuilder("SET 'scan.mode' = '").append(normalizedMode).append("';");
        if (timestampMillis != null) override.append("\nSET 'scan.timestamp-millis' = '").append(timestampMillis).append("';");
        if (snapshotId != null) override.append("\nSET 'scan.snapshot-id' = '").append(snapshotId).append("';");
        String content = job.getContent() == null ? "" : job.getContent().trim();
        job.setContent(content.isEmpty() ? override.toString() : override + "\n\n" + content);
    }

    private List<PaimonTableStartupOverride> parsePaimonTableStartupOverrides(String json) {
        if (!StringUtils.hasText(json)) return List.of();
        try {
            List<PaimonTableStartupOverride> overrides = objectMapper.readValue(
                    json, new TypeReference<List<PaimonTableStartupOverride>>() {});
            if (overrides == null) return List.of();
            java.util.Set<String> seenTables = new java.util.HashSet<>();
            for (PaimonTableStartupOverride override : overrides) {
                if (override == null || !StringUtils.hasText(override.table()) || !StringUtils.hasText(override.mode())) {
                    throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Paimon 表级启动设置缺少表名或 scan.mode");
                }
                String table = override.table().trim();
                String[] parts = table.split("\\.", -1);
                if (parts.length != 3 || java.util.Arrays.stream(parts).anyMatch(part -> !part.matches("[\\p{L}_][\\p{L}\\p{N}_$-]*"))) {
                    throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Paimon 表名必须是 catalog.database.table 格式：" + table);
                }
                if (!seenTables.add(table.toLowerCase(java.util.Locale.ROOT))) {
                    throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Paimon 表不能重复设置：" + table);
                }
                String mode = override.mode().trim().toLowerCase(java.util.Locale.ROOT);
                if (!java.util.Set.of("latest-full", "latest", "from-timestamp", "from-snapshot", "from-snapshot-full").contains(mode)) {
                    throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "不支持的 Paimon scan.mode：" + mode);
                }
                if ("from-timestamp".equals(mode)) {
                    if (override.timestampMillis() == null || override.timestampMillis() < 0 || override.snapshotId() != null) {
                        throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), table + " 的 from-timestamp 设置无效");
                    }
                } else if (override.timestampMillis() != null) {
                    throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), table + " 只有 from-timestamp 模式可设置时间戳");
                }
                if ("from-snapshot".equals(mode) || "from-snapshot-full".equals(mode)) {
                    if (override.snapshotId() == null || override.snapshotId() < 1) {
                        throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), table + " 需要有效的 Snapshot ID");
                    }
                } else if (override.snapshotId() != null) {
                    throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), table + " 只有 from-snapshot 模式可设置 Snapshot ID");
                }
            }
            return overrides;
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Paimon 表级启动设置格式无效");
        }
    }

    private void applyPaimonTableStartupOverrides(Job job, String json) {
        if (!"SQL".equalsIgnoreCase(job.getJobType())) return;
        List<PaimonTableStartupOverride> overrides = parsePaimonTableStartupOverrides(json);
        if (overrides.isEmpty()) return;
        StringBuilder statements = new StringBuilder();
        for (PaimonTableStartupOverride override : overrides) {
            String prefix = "paimon." + override.table() + ".scan.";
            appendSetStatement(statements, prefix + "mode", override.mode());
            if (override.timestampMillis() != null) appendSetStatement(statements, prefix + "timestamp-millis", override.timestampMillis().toString());
            if (override.snapshotId() != null) appendSetStatement(statements, prefix + "snapshot-id", override.snapshotId().toString());
        }
        String content = job.getContent() == null ? "" : job.getContent().trim();
        job.setContent(content.isEmpty() ? statements.toString() : statements + "\n\n" + content);
    }

    private void appendSetStatement(StringBuilder sql, String key, String value) {
        if (sql.length() > 0) sql.append('\n');
        sql.append("SET '").append(key).append("' = '").append(value).append("';");
    }

    private record PaimonTableStartupOverride(String table, String mode, Long timestampMillis, Long snapshotId) { }

    private String appendRunnerArgument(String args, String name, Object value) {
        String existing = args == null ? "" : args.trim();
        return (existing.isEmpty() ? "" : existing + " ") + name + " " + value;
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

}
