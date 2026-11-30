package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.mapper.JobExecutionMapper;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobExecution;
import com.rayflow.server.model.enums.CleanupStatus;
import com.rayflow.server.model.enums.FlinkExecutionStatus;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import com.rayflow.server.util.SensitiveLogSanitizer;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Objects;

@Slf4j
@Service
@RequiredArgsConstructor
public class JobExecutionService extends ServiceImpl<JobExecutionMapper, JobExecution> {

    private static final int EXECUTION_DETAIL_TEXT_LIMIT = 200_000;

    private final RayflowFlinkProperties flinkProperties;
    private final ObjectMapper objectMapper;

    public JobExecution createSubmitting(
            Long jobId,
            Long versionId,
            String versionName,
            Long tenantId,
            Long createdBy,
            Long runtimeClusterId) {
        JobExecution execution = new JobExecution();
        execution.setJobId(jobId);
        execution.setVersionId(versionId);
        execution.setVersionName(versionName);
        execution.setTenantId(tenantId);
        execution.setCreatedBy(createdBy);
        execution.setRuntimeClusterId(runtimeClusterId);
        execution.setStatus(FlinkExecutionStatus.SUBMITTING.value());
        execution.setStartTime(LocalDateTime.now());
        this.save(execution);
        return execution;
    }

    public List<JobExecution> listInterruptedLocalExecutions() {
        return baseMapper.selectInterruptedLocalExecutions();
    }

    public void markRunning(JobExecution execution, String flinkJobId) {
        markRunning(execution, flinkJobId, null);
    }

    public void markRunning(JobExecution execution, String flinkJobId, String k8sDeploymentName) {
        if (execution == null) {
            return;
        }
        execution.setFlinkJobId(flinkJobId);
        if (StringUtils.hasText(k8sDeploymentName)) {
            execution.setK8sDeploymentName(k8sDeploymentName);
        }
        execution.setStatus(FlinkExecutionStatus.RUNNING.value());
        this.updateById(execution);
    }

    public boolean markLocalRunningIfSubmitting(JobExecution execution) {
        if (execution == null || execution.getId() == null) {
            return false;
        }
        boolean updated = baseMapper.markLocalRunningIfSubmitting(execution.getId()) == 1;
        if (updated) {
            execution.setStatus(FlinkExecutionStatus.RUNNING.value());
        }
        return updated;
    }

    public boolean markLocalTerminalIfActive(JobExecution execution, String status, String output) {
        if (execution == null || execution.getId() == null) {
            return false;
        }
        boolean updated = baseMapper.markLocalTerminalIfActive(execution.getId(), status, output) == 1;
        if (updated) {
            execution.setStatus(status);
            execution.setErrorLog(output);
        }
        return updated;
    }

    public boolean isCanceled(Long executionId) {
        JobExecution execution = getSummaryById(executionId);
        return execution != null && FlinkExecutionStatus.CANCELED.value().equalsIgnoreCase(execution.getStatus());
    }

    public void markTerminal(JobExecution execution, String trackingId, String status, String errorLog) {
        if (execution == null) {
            return;
        }
        if (StringUtils.hasText(trackingId)) {
            execution.setFlinkJobId(trackingId);
        }
        execution.setStatus(status);
        if (StringUtils.hasText(errorLog)) {
            execution.setErrorLog(errorLog);
        }
        finish(execution);
    }

    public void attachSubmitPayload(JobExecution execution, String submitPayload) {
        if (execution == null || execution.getId() == null || !StringUtils.hasText(submitPayload)) {
            return;
        }
        String payload = SensitiveLogSanitizer.sanitize(submitPayload);
        execution.setSubmitPayload(payload);
        baseMapper.update(null, new LambdaUpdateWrapper<JobExecution>()
                .eq(JobExecution::getId, execution.getId())
                .set(JobExecution::getSubmitPayload, payload)
                .set(JobExecution::getUpdatedAt, LocalDateTime.now()));
    }

    boolean failIfSubmitting(JobExecution execution, String errorLog) {
        return completeIfSubmitting(execution, FlinkExecutionStatus.FAILED.value(), null, null, errorLog);
    }

    boolean completeIfSubmitting(JobExecution execution, String status, String flinkJobId, String deploymentName, String errorLog) {
        LocalDateTime now = LocalDateTime.now();
        boolean terminal = FlinkExecutionStatus.isTerminal(status);
        Long duration = terminal && execution.getStartTime() != null
                ? Duration.between(execution.getStartTime(), now).toMillis() : null;
        boolean updated = baseMapper.update(null, new LambdaUpdateWrapper<JobExecution>()
                .eq(JobExecution::getId, execution.getId())
                .eq(JobExecution::getTenantId, execution.getTenantId())
                .eq(JobExecution::getStatus, FlinkExecutionStatus.SUBMITTING.value())
                .set(JobExecution::getStatus, status)
                .set(StringUtils.hasText(flinkJobId), JobExecution::getFlinkJobId, flinkJobId)
                .set(StringUtils.hasText(deploymentName), JobExecution::getK8sDeploymentName, deploymentName)
                .set(errorLog != null, JobExecution::getErrorLog, errorLog)
                .set(terminal, JobExecution::getEndTime, now)
                .set(terminal, JobExecution::getDuration, duration)
                .set(JobExecution::getUpdatedAt, now)) == 1;
        if (updated) {
            execution.setStatus(status);
            if (errorLog != null) execution.setErrorLog(errorLog);
            if (StringUtils.hasText(flinkJobId)) execution.setFlinkJobId(flinkJobId);
            if (StringUtils.hasText(deploymentName)) execution.setK8sDeploymentName(deploymentName);
            if (terminal) {
                execution.setEndTime(now);
                execution.setDuration(duration);
            }
        }
        return updated;
    }

    public void markFailed(JobExecution execution, String errorLog) {
        if (execution == null) {
            return;
        }
        execution.setStatus(FlinkExecutionStatus.FAILED.value());
        execution.setErrorLog(errorLog);
        finish(execution);
    }

    public void syncStatus(Long executionId, String status, String errorLog) {
        syncStatus(executionId, status, errorLog, null, null, false);
    }

    public void syncK8sStatus(
            Long executionId,
            String status,
            String errorLog,
            Long runtimeClusterId,
            String operatorStatusSnapshot) {
        syncStatus(executionId, status, errorLog, runtimeClusterId, operatorStatusSnapshot, true);
    }

    private void syncStatus(
            Long executionId,
            String status,
            String errorLog,
            Long runtimeClusterId,
            String operatorStatusSnapshot,
            boolean scheduleK8sCleanup) {
        if (executionId == null || !StringUtils.hasText(status)) {
            return;
        }
        JobExecution execution = getSyncStateById(executionId);
        if (execution == null) {
            return;
        }
        boolean sameStatus = status.equalsIgnoreCase(execution.getStatus());
        boolean hasNewErrorLog = StringUtils.hasText(errorLog);
        boolean hasNewSnapshot = StringUtils.hasText(operatorStatusSnapshot);
        if (sameStatus && !hasNewErrorLog && !hasNewSnapshot
                && (!FlinkExecutionStatus.isTerminal(status) || execution.getEndTime() != null)) {
            return;
        }
        execution.setStatus(status);
        if (hasNewErrorLog) {
            execution.setErrorLog(errorLog);
        }
        if (runtimeClusterId != null) {
            execution.setRuntimeClusterId(runtimeClusterId);
        }
        if (hasNewSnapshot) {
            execution.setOperatorStatusSnapshot(operatorStatusSnapshot);
        }
        if (FlinkExecutionStatus.isTerminal(status)) {
            if (scheduleK8sCleanup && cleanupNotScheduled(execution)) {
                execution.setCleanupStatus(CleanupStatus.PENDING.value());
                execution.setCleanupAfter(LocalDateTime.now().plusSeconds(retentionSeconds(status)));
                execution.setCleanupAttempts(0);
                execution.setCleanupError(null);
                execution.setCleanupClaimedAt(null);
                execution.setCleanupCompletedAt(null);
            }
            finish(execution);
            return;
        }
        this.updateById(execution);
    }

    public void syncCanceled(Long executionId) {
        syncStatus(executionId, FlinkExecutionStatus.CANCELED.value(), null);
    }

    public void syncCanceled(Long executionId, String reason) {
        syncStatus(executionId, FlinkExecutionStatus.CANCELED.value(),
                StringUtils.hasText(reason) ? "取消原因：" + reason.trim() : null);
    }

    public boolean markRestartingIfChanged(Long executionId, String errorLog, Long observedRestartTime) {
        return executionId != null
                && baseMapper.markRestartingIfChanged(executionId,
                        abbreviate(errorLog, EXECUTION_DETAIL_TEXT_LIMIT), observedRestartTime) == 1;
    }

    public boolean claimFlinkRestart(Long executionId, long eventTime) {
        return executionId != null && baseMapper.claimFlinkRestart(executionId, eventTime) == 1;
    }

    public boolean claimJobManagerOom(Long executionId, long eventTime) {
        return executionId != null && baseMapper.claimJobManagerOom(executionId, eventTime) == 1;
    }

    public List<JobExecution> listCleanupCandidates(int limit) {
        LocalDateTime now = LocalDateTime.now();
        return this.list(new LambdaQueryWrapper<JobExecution>()
                .select(JobExecution::getId)
                .and(wrapper -> wrapper
                        .in(JobExecution::getCleanupStatus, CleanupStatus.PENDING.value(), CleanupStatus.FAILED.value())
                        .or(stale -> stale
                                .eq(JobExecution::getCleanupStatus, CleanupStatus.CLEANING.value())
                                .lt(JobExecution::getCleanupClaimedAt, now.minusMinutes(5))))
                .le(JobExecution::getCleanupAfter, now)
                .orderByAsc(JobExecution::getCleanupAfter)
                .last("LIMIT " + Math.max(1, limit)));
    }

    public JobExecution getCleanupTarget(Long executionId) {
        if (executionId == null) {
            return null;
        }
        return this.getOne(new LambdaQueryWrapper<JobExecution>()
                .select(
                        JobExecution::getId,
                        JobExecution::getJobId,
                        JobExecution::getStatus,
                        JobExecution::getSubmitPayload,
                        JobExecution::getK8sDeploymentName,
                        JobExecution::getRuntimeClusterId,
                        JobExecution::getCleanupAttempts)
                .eq(JobExecution::getId, executionId)
                .last("LIMIT 1"));
    }

    public boolean claimCleanup(Long executionId) {
        return executionId != null && baseMapper.claimCleanup(executionId) == 1;
    }

    public void markCleanupSucceeded(Long executionId) {
        this.lambdaUpdate()
                .eq(JobExecution::getId, executionId)
                .set(JobExecution::getCleanupStatus, CleanupStatus.SUCCEEDED.value())
                .set(JobExecution::getCleanupCompletedAt, LocalDateTime.now())
                .set(JobExecution::getCleanupClaimedAt, null)
                .set(JobExecution::getCleanupError, null)
                .update();
    }

    public void saveOperatorStatusSnapshot(Long executionId, String snapshot) {
        if (executionId == null || !StringUtils.hasText(snapshot)) {
            return;
        }
        this.lambdaUpdate()
                .eq(JobExecution::getId, executionId)
                .set(JobExecution::getOperatorStatusSnapshot, snapshot)
                .update();
    }

    public void saveRuntimeTracking(Long executionId, String flinkJobId, String k8sDeploymentName) {
        if (executionId == null) {
            return;
        }
        boolean hasFlinkJobId = StringUtils.hasText(flinkJobId);
        boolean hasDeploymentName = StringUtils.hasText(k8sDeploymentName);
        if (!hasFlinkJobId && !hasDeploymentName) {
            return;
        }
        var update = this.lambdaUpdate().eq(JobExecution::getId, executionId);
        if (hasFlinkJobId) {
            update.set(JobExecution::getFlinkJobId, flinkJobId);
        }
        if (hasDeploymentName) {
            update.set(JobExecution::getK8sDeploymentName, k8sDeploymentName);
        }
        update.update();
    }

    public void markCleanupFailed(Long executionId, int attempts, String error) {
        long retrySeconds = Math.min(60L << Math.min(Math.max(attempts - 1, 0), 4), 900L);
        this.lambdaUpdate()
                .eq(JobExecution::getId, executionId)
                .set(JobExecution::getCleanupStatus, CleanupStatus.FAILED.value())
                .set(JobExecution::getCleanupAfter, LocalDateTime.now().plusSeconds(retrySeconds))
                .set(JobExecution::getCleanupClaimedAt, null)
                .set(JobExecution::getCleanupError, abbreviate(error, 4000))
                .update();
    }

    public List<JobExecution> listSummaryByJob(Long jobId, Long tenantId, int limit) {
        return this.list(new LambdaQueryWrapper<JobExecution>()
                .select(
                        JobExecution::getId,
                        JobExecution::getJobId,
                        JobExecution::getVersionId,
                        JobExecution::getVersionName,
                        JobExecution::getFlinkJobId,
                        JobExecution::getK8sDeploymentName,
                        JobExecution::getStatus,
                        JobExecution::getRuntimeClusterId,
                        JobExecution::getCleanupStatus,
                        JobExecution::getCleanupAfter,
                        JobExecution::getCleanupAttempts,
                        JobExecution::getCleanupCompletedAt,
                        JobExecution::getStartTime,
                        JobExecution::getEndTime,
                        JobExecution::getDuration,
                        JobExecution::getCreatedBy,
                        JobExecution::getCreatedAt,
                        JobExecution::getUpdatedAt)
                .eq(JobExecution::getJobId, jobId)
                .eq(JobExecution::getTenantId, tenantId)
                .orderByDesc(JobExecution::getId)
                .last("LIMIT " + Math.max(1, limit)));
    }

    public JobExecution getDetailByJob(Long jobId, Long executionId, Long tenantId) {
        if (jobId == null || executionId == null || tenantId == null) {
            return null;
        }
        return baseMapper.selectDetailByJob(jobId, executionId, tenantId, EXECUTION_DETAIL_TEXT_LIMIT);
    }

    public JobExecution getSummaryById(Long executionId) {
        if (executionId == null) {
            return null;
        }
        return this.getOne(new LambdaQueryWrapper<JobExecution>()
                .select(
                        JobExecution::getId,
                        JobExecution::getJobId,
                        JobExecution::getVersionId,
                        JobExecution::getVersionName,
                        JobExecution::getFlinkJobId,
                        JobExecution::getK8sDeploymentName,
                        JobExecution::getStatus,
                        JobExecution::getRuntimeClusterId,
                        JobExecution::getCleanupStatus,
                        JobExecution::getCleanupAfter,
                        JobExecution::getCleanupAttempts,
                        JobExecution::getCleanupCompletedAt,
                        JobExecution::getStartTime,
                        JobExecution::getEndTime,
                        JobExecution::getDuration,
                        JobExecution::getTenantId,
                        JobExecution::getCreatedBy,
                        JobExecution::getCreatedAt,
                        JobExecution::getUpdatedAt)
                .eq(JobExecution::getId, executionId)
                .last("LIMIT 1"));
    }

    public JobExecution findActiveByFlinkJobId(String flinkJobId, Long tenantId) {
        if (!StringUtils.hasText(flinkJobId) || tenantId == null) return null;
        return this.getOne(new LambdaQueryWrapper<JobExecution>()
                .select(JobExecution::getId, JobExecution::getJobId, JobExecution::getStatus)
                .eq(JobExecution::getTenantId, tenantId)
                .eq(JobExecution::getFlinkJobId, flinkJobId.trim())
                .in(JobExecution::getStatus, FlinkExecutionStatus.SUBMITTING.value(), FlinkExecutionStatus.RUNNING.value())
                .last("LIMIT 1"));
    }

    public JobExecution getRuntimeReferenceById(Long executionId) {
        if (executionId == null) {
            return null;
        }
        return this.getOne(new LambdaQueryWrapper<JobExecution>()
                .select(
                        JobExecution::getId,
                        JobExecution::getJobId,
                        JobExecution::getTenantId,
                        JobExecution::getFlinkJobId,
                        JobExecution::getK8sDeploymentName,
                        JobExecution::getRuntimeClusterId,
                        JobExecution::getSubmitPayload)
                .eq(JobExecution::getId, executionId)
                .last("LIMIT 1"));
    }

    public JobExecution getCurrentRuntimeReference(Job job) {
        if (job == null || job.getCurrentExecutionId() == null) {
            return null;
        }
        JobExecution execution = getRuntimeReferenceById(job.getCurrentExecutionId());
        if (execution == null
                || !Objects.equals(job.getId(), execution.getJobId())
                || !Objects.equals(job.getTenantId(), execution.getTenantId())) {
            return null;
        }
        return execution;
    }

    public List<JobExecution> listRuntimeVersionReferences(Collection<Long> executionIds, Long tenantId) {
        if (executionIds == null || executionIds.isEmpty()) {
            return List.of();
        }
        return lambdaQuery()
                .select(JobExecution::getId, JobExecution::getVersionId, JobExecution::getVersionName)
                .in(JobExecution::getId, executionIds)
                .eq(JobExecution::getTenantId, tenantId)
                .list();
    }

    public Long resolveRuntimeClusterId(JobExecution execution, Long fallbackClusterId) {
        if (execution == null) {
            return fallbackClusterId;
        }
        if (execution.getRuntimeClusterId() != null) {
            return execution.getRuntimeClusterId();
        }
        if (!StringUtils.hasText(execution.getSubmitPayload())) {
            return fallbackClusterId;
        }
        try {
            long clusterId = objectMapper.readTree(execution.getSubmitPayload()).path("clusterId").asLong(0);
            return clusterId > 0 ? clusterId : fallbackClusterId;
        } catch (Exception e) {
            log.warn("Failed to read runtime cluster from execution payload, executionId={}: {}",
                    execution.getId(), e.getMessage());
            return fallbackClusterId;
        }
    }

    public List<JobExecution> listPrunableByJob(Long jobId, Long tenantId, int retention) {
        List<Long> retainedIds = this.list(new LambdaQueryWrapper<JobExecution>()
                .select(JobExecution::getId)
                .eq(JobExecution::getJobId, jobId)
                .eq(JobExecution::getTenantId, tenantId)
                .in(JobExecution::getStatus, FlinkExecutionStatus.TERMINAL_ALIASES)
                .orderByDesc(JobExecution::getId)
                        .last("LIMIT " + Math.max(1, retention)))
                .stream()
                .map(JobExecution::getId)
                .toList();
        LambdaQueryWrapper<JobExecution> query = new LambdaQueryWrapper<JobExecution>()
                .select(
                        JobExecution::getId,
                        JobExecution::getJobId,
                        JobExecution::getK8sDeploymentName,
                        JobExecution::getRuntimeClusterId)
                .eq(JobExecution::getJobId, jobId)
                .eq(JobExecution::getTenantId, tenantId)
                .in(JobExecution::getStatus, FlinkExecutionStatus.TERMINAL_ALIASES);
        if (!retainedIds.isEmpty()) {
            query.notIn(JobExecution::getId, retainedIds);
        }
        return this.list(query);
    }

    public boolean hardDeleteTerminal(Long executionId, Long jobId, Long tenantId) {
        return executionId != null
                && jobId != null
                && tenantId != null
                && baseMapper.hardDeleteTerminalById(executionId, jobId, tenantId) == 1;
    }

    public boolean hardDeletePreviouslyHiddenTerminal(Long jobId, Long tenantId) {
        return jobId != null && tenantId != null
                && baseMapper.hardDeletePreviouslyHiddenTerminalByJob(jobId, tenantId) > 0;
    }

    private JobExecution getSyncStateById(Long executionId) {
        if (executionId == null) {
            return null;
        }
        return baseMapper.selectSyncStateById(executionId);
    }

    private void finish(JobExecution execution) {
        if (execution.getEndTime() == null) {
            execution.setEndTime(LocalDateTime.now());
        }
        if (execution.getStartTime() != null) {
            execution.setDuration(Duration.between(execution.getStartTime(), execution.getEndTime()).toMillis());
        }
        this.updateById(execution);
    }

    private boolean cleanupNotScheduled(JobExecution execution) {
        return !StringUtils.hasText(execution.getCleanupStatus())
                || CleanupStatus.NOT_REQUIRED.value().equalsIgnoreCase(execution.getCleanupStatus());
    }

    private long retentionSeconds(String status) {
        RayflowFlinkProperties.K8sCleanup cleanup = flinkProperties.k8sCleanup();
        return FlinkExecutionStatus.retentionSeconds(
                status,
                cleanup.finishedRetentionSeconds(),
                cleanup.failedRetentionSeconds(),
                cleanup.canceledRetentionSeconds());
    }

    private static String abbreviate(String value, int maxLength) {
        if (value == null || value.length() <= maxLength) {
            return value;
        }
        return value.substring(0, maxLength);
    }
}
