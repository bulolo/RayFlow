package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.mapper.FlinkJobExecutionMapper;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.FlinkJobExecution;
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
public class FlinkJobExecutionService extends ServiceImpl<FlinkJobExecutionMapper, FlinkJobExecution> {

    private static final int EXECUTION_DETAIL_TEXT_LIMIT = 200_000;

    private final RayflowFlinkProperties flinkProperties;
    private final ObjectMapper objectMapper;

    public FlinkJobExecution createSubmitting(
            Long jobId,
            Long versionId,
            String versionName,
            Long tenantId,
            Long createdBy,
            Long runtimeClusterId,
            Long projectId) {
        FlinkJobExecution execution = new FlinkJobExecution();
        execution.setJobId(jobId);
        execution.setVersionId(versionId);
        execution.setVersionName(versionName);
        execution.setTenantId(tenantId);
        execution.setProjectId(projectId);
        execution.setCreatedBy(createdBy);
        execution.setRuntimeClusterId(runtimeClusterId);
        execution.setStatus(FlinkExecutionStatus.SUBMITTING.value());
        execution.setStartTime(LocalDateTime.now());
        this.save(execution);
        return execution;
    }

    public List<FlinkJobExecution> listInterruptedShellExecutions() {
        return baseMapper.selectInterruptedShellExecutions();
    }

    public void markRunning(FlinkJobExecution execution, String flinkJobId) {
        markRunning(execution, flinkJobId, null);
    }

    public void markRunning(FlinkJobExecution execution, String flinkJobId, String k8sDeploymentName) {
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

    public boolean markShellRunningIfSubmitting(FlinkJobExecution execution) {
        if (execution == null || execution.getId() == null) {
            return false;
        }
        boolean updated = baseMapper.markShellRunningIfSubmitting(execution.getId()) == 1;
        if (updated) {
            execution.setStatus(FlinkExecutionStatus.RUNNING.value());
        }
        return updated;
    }

    public boolean markShellTerminalIfActive(FlinkJobExecution execution, String status, String output) {
        if (execution == null || execution.getId() == null) {
            return false;
        }
        boolean updated = baseMapper.markShellTerminalIfActive(execution.getId(), status, output) == 1;
        if (updated) {
            execution.setStatus(status);
            execution.setErrorLog(output);
        }
        return updated;
    }

    public void markTerminal(FlinkJobExecution execution, String trackingId, String status, String errorLog) {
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

    public void attachSubmitPayload(FlinkJobExecution execution, String submitPayload) {
        if (execution == null || !StringUtils.hasText(submitPayload)) {
            return;
        }
        execution.setSubmitPayload(SensitiveLogSanitizer.sanitize(submitPayload));
        this.updateById(execution);
    }

    public void markFailed(FlinkJobExecution execution, String errorLog) {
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
        FlinkJobExecution execution = getSyncStateById(executionId);
        if (execution == null) {
            return;
        }
        boolean sameStatus = status.equalsIgnoreCase(execution.getStatus());
        boolean hasNewErrorLog = StringUtils.hasText(errorLog);
        boolean hasNewSnapshot = StringUtils.hasText(operatorStatusSnapshot);
        if (sameStatus && !hasNewErrorLog && !hasNewSnapshot
                && (!isTerminal(status) || execution.getEndTime() != null)) {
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
        if (isTerminal(status)) {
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

    public boolean markRestartingIfChanged(Long executionId, String errorLog) {
        return executionId != null
                && baseMapper.markRestartingIfChanged(executionId, abbreviate(errorLog, EXECUTION_DETAIL_TEXT_LIMIT)) == 1;
    }

    public List<FlinkJobExecution> listCleanupCandidates(int limit) {
        LocalDateTime now = LocalDateTime.now();
        return this.list(new LambdaQueryWrapper<FlinkJobExecution>()
                .select(FlinkJobExecution::getId)
                .and(wrapper -> wrapper
                        .in(FlinkJobExecution::getCleanupStatus, CleanupStatus.PENDING.value(), CleanupStatus.FAILED.value())
                        .or(stale -> stale
                                .eq(FlinkJobExecution::getCleanupStatus, CleanupStatus.CLEANING.value())
                                .lt(FlinkJobExecution::getCleanupClaimedAt, now.minusMinutes(5))))
                .le(FlinkJobExecution::getCleanupAfter, now)
                .orderByAsc(FlinkJobExecution::getCleanupAfter)
                .last("LIMIT " + Math.max(1, limit)));
    }

    public FlinkJobExecution getCleanupTarget(Long executionId) {
        if (executionId == null) {
            return null;
        }
        return this.getOne(new LambdaQueryWrapper<FlinkJobExecution>()
                .select(
                        FlinkJobExecution::getId,
                        FlinkJobExecution::getJobId,
                        FlinkJobExecution::getK8sDeploymentName,
                        FlinkJobExecution::getRuntimeClusterId,
                        FlinkJobExecution::getCleanupAttempts)
                .eq(FlinkJobExecution::getId, executionId)
                .last("LIMIT 1"));
    }

    public boolean claimCleanup(Long executionId) {
        return executionId != null && baseMapper.claimCleanup(executionId) == 1;
    }

    public void markCleanupSucceeded(Long executionId) {
        this.lambdaUpdate()
                .eq(FlinkJobExecution::getId, executionId)
                .set(FlinkJobExecution::getCleanupStatus, CleanupStatus.SUCCEEDED.value())
                .set(FlinkJobExecution::getCleanupCompletedAt, LocalDateTime.now())
                .set(FlinkJobExecution::getCleanupClaimedAt, null)
                .set(FlinkJobExecution::getCleanupError, null)
                .update();
    }

    public void saveOperatorStatusSnapshot(Long executionId, String snapshot) {
        if (executionId == null || !StringUtils.hasText(snapshot)) {
            return;
        }
        this.lambdaUpdate()
                .eq(FlinkJobExecution::getId, executionId)
                .set(FlinkJobExecution::getOperatorStatusSnapshot, snapshot)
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
        var update = this.lambdaUpdate().eq(FlinkJobExecution::getId, executionId);
        if (hasFlinkJobId) {
            update.set(FlinkJobExecution::getFlinkJobId, flinkJobId);
        }
        if (hasDeploymentName) {
            update.set(FlinkJobExecution::getK8sDeploymentName, k8sDeploymentName);
        }
        update.update();
    }

    public void markCleanupFailed(Long executionId, int attempts, String error) {
        long retrySeconds = Math.min(60L << Math.min(Math.max(attempts - 1, 0), 4), 900L);
        this.lambdaUpdate()
                .eq(FlinkJobExecution::getId, executionId)
                .set(FlinkJobExecution::getCleanupStatus, CleanupStatus.FAILED.value())
                .set(FlinkJobExecution::getCleanupAfter, LocalDateTime.now().plusSeconds(retrySeconds))
                .set(FlinkJobExecution::getCleanupClaimedAt, null)
                .set(FlinkJobExecution::getCleanupError, abbreviate(error, 4000))
                .update();
    }

    public List<FlinkJobExecution> listSummaryByJob(Long jobId, Long tenantId, int limit) {
        return this.list(new LambdaQueryWrapper<FlinkJobExecution>()
                .select(
                        FlinkJobExecution::getId,
                        FlinkJobExecution::getJobId,
                        FlinkJobExecution::getVersionId,
                        FlinkJobExecution::getVersionName,
                        FlinkJobExecution::getFlinkJobId,
                        FlinkJobExecution::getK8sDeploymentName,
                        FlinkJobExecution::getStatus,
                        FlinkJobExecution::getRuntimeClusterId,
                        FlinkJobExecution::getCleanupStatus,
                        FlinkJobExecution::getCleanupAfter,
                        FlinkJobExecution::getCleanupAttempts,
                        FlinkJobExecution::getCleanupCompletedAt,
                        FlinkJobExecution::getStartTime,
                        FlinkJobExecution::getEndTime,
                        FlinkJobExecution::getDuration,
                        FlinkJobExecution::getCreatedBy,
                        FlinkJobExecution::getCreatedAt,
                        FlinkJobExecution::getUpdatedAt)
                .eq(FlinkJobExecution::getJobId, jobId)
                .eq(FlinkJobExecution::getTenantId, tenantId)
                .orderByDesc(FlinkJobExecution::getId)
                .last("LIMIT " + Math.max(1, limit)));
    }

    public FlinkJobExecution getDetailByJob(Long jobId, Long executionId, Long tenantId) {
        if (jobId == null || executionId == null || tenantId == null) {
            return null;
        }
        return baseMapper.selectDetailByJob(jobId, executionId, tenantId, EXECUTION_DETAIL_TEXT_LIMIT);
    }

    public FlinkJobExecution getSummaryById(Long executionId) {
        if (executionId == null) {
            return null;
        }
        return this.getOne(new LambdaQueryWrapper<FlinkJobExecution>()
                .select(
                        FlinkJobExecution::getId,
                        FlinkJobExecution::getJobId,
                        FlinkJobExecution::getVersionId,
                        FlinkJobExecution::getVersionName,
                        FlinkJobExecution::getFlinkJobId,
                        FlinkJobExecution::getK8sDeploymentName,
                        FlinkJobExecution::getStatus,
                        FlinkJobExecution::getRuntimeClusterId,
                        FlinkJobExecution::getCleanupStatus,
                        FlinkJobExecution::getCleanupAfter,
                        FlinkJobExecution::getCleanupAttempts,
                        FlinkJobExecution::getCleanupCompletedAt,
                        FlinkJobExecution::getStartTime,
                        FlinkJobExecution::getEndTime,
                        FlinkJobExecution::getDuration,
                        FlinkJobExecution::getTenantId,
                        FlinkJobExecution::getCreatedBy,
                        FlinkJobExecution::getCreatedAt,
                        FlinkJobExecution::getUpdatedAt)
                .eq(FlinkJobExecution::getId, executionId)
                .last("LIMIT 1"));
    }

    public FlinkJobExecution getRuntimeReferenceById(Long executionId) {
        if (executionId == null) {
            return null;
        }
        return this.getOne(new LambdaQueryWrapper<FlinkJobExecution>()
                .select(
                        FlinkJobExecution::getId,
                        FlinkJobExecution::getJobId,
                        FlinkJobExecution::getTenantId,
                        FlinkJobExecution::getFlinkJobId,
                        FlinkJobExecution::getK8sDeploymentName,
                        FlinkJobExecution::getRuntimeClusterId,
                        FlinkJobExecution::getSubmitPayload)
                .eq(FlinkJobExecution::getId, executionId)
                .last("LIMIT 1"));
    }

    public FlinkJobExecution getCurrentRuntimeReference(FlinkJob job) {
        if (job == null || job.getCurrentExecutionId() == null) {
            return null;
        }
        FlinkJobExecution execution = getRuntimeReferenceById(job.getCurrentExecutionId());
        if (execution == null
                || !Objects.equals(job.getId(), execution.getJobId())
                || !Objects.equals(job.getTenantId(), execution.getTenantId())) {
            return null;
        }
        return execution;
    }

    public List<FlinkJobExecution> listRuntimeVersionReferences(Collection<Long> executionIds, Long tenantId) {
        if (executionIds == null || executionIds.isEmpty()) {
            return List.of();
        }
        return lambdaQuery()
                .select(FlinkJobExecution::getId, FlinkJobExecution::getVersionId, FlinkJobExecution::getVersionName)
                .in(FlinkJobExecution::getId, executionIds)
                .eq(FlinkJobExecution::getTenantId, tenantId)
                .list();
    }

    public Long resolveRuntimeClusterId(FlinkJobExecution execution, Long fallbackClusterId) {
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

    public List<FlinkJobExecution> listPrunableByJob(Long jobId, Long tenantId, int retention) {
        List<Long> retainedIds = this.list(new LambdaQueryWrapper<FlinkJobExecution>()
                        .select(FlinkJobExecution::getId)
                        .eq(FlinkJobExecution::getJobId, jobId)
                        .eq(FlinkJobExecution::getTenantId, tenantId)
                        .orderByDesc(FlinkJobExecution::getId)
                        .last("LIMIT " + Math.max(1, retention)))
                .stream()
                .map(FlinkJobExecution::getId)
                .toList();
        LambdaQueryWrapper<FlinkJobExecution> query = new LambdaQueryWrapper<FlinkJobExecution>()
                .select(
                        FlinkJobExecution::getId,
                        FlinkJobExecution::getJobId,
                        FlinkJobExecution::getK8sDeploymentName,
                        FlinkJobExecution::getRuntimeClusterId)
                .eq(FlinkJobExecution::getJobId, jobId)
                .eq(FlinkJobExecution::getTenantId, tenantId);
        if (!retainedIds.isEmpty()) {
            query.notIn(FlinkJobExecution::getId, retainedIds);
        }
        return this.list(query);
    }

    private FlinkJobExecution getSyncStateById(Long executionId) {
        if (executionId == null) {
            return null;
        }
        return baseMapper.selectSyncStateById(executionId);
    }

    private void finish(FlinkJobExecution execution) {
        if (execution.getEndTime() == null) {
            execution.setEndTime(LocalDateTime.now());
        }
        if (execution.getStartTime() != null) {
            execution.setDuration(Duration.between(execution.getStartTime(), execution.getEndTime()).toMillis());
        }
        this.updateById(execution);
    }

    private static boolean isTerminal(String status) {
        return FlinkExecutionStatus.isTerminal(status);
    }

    private boolean cleanupNotScheduled(FlinkJobExecution execution) {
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
