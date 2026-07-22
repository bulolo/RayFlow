package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.mapper.FlinkJobExecutionMapper;
import com.rayflow.server.model.entity.FlinkJobExecution;
import com.rayflow.server.model.enums.CleanupStatus;
import com.rayflow.server.model.enums.FlinkExecutionStatus;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Objects;

@Slf4j
@Service
@RequiredArgsConstructor
public class FlinkJobExecutionService extends ServiceImpl<FlinkJobExecutionMapper, FlinkJobExecution> {

    private final RayflowFlinkProperties flinkProperties;

    public FlinkJobExecution createSubmitting(Long jobId, Long versionId, String versionName, Long tenantId, Long createdBy) {
        FlinkJobExecution execution = new FlinkJobExecution();
        execution.setJobId(jobId);
        execution.setVersionId(versionId);
        execution.setVersionName(versionName);
        execution.setTenantId(tenantId);
        execution.setCreatedBy(createdBy);
        execution.setStatus(FlinkExecutionStatus.SUBMITTING.value());
        execution.setStartTime(LocalDateTime.now());
        this.save(execution);
        return execution;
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
        execution.setSubmitPayload(submitPayload);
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
        FlinkJobExecution execution = getById(executionId);
        if (execution == null) {
            return;
        }
        boolean sameStatus = status.equalsIgnoreCase(execution.getStatus());
        boolean sameErrorLog = !StringUtils.hasText(errorLog) || Objects.equals(errorLog, execution.getErrorLog());
        boolean sameSnapshot = !StringUtils.hasText(operatorStatusSnapshot)
                || Objects.equals(operatorStatusSnapshot, execution.getOperatorStatusSnapshot());
        if (sameStatus && sameErrorLog && sameSnapshot
                && (!isTerminal(status) || execution.getEndTime() != null)) {
            return;
        }
        execution.setStatus(status);
        if (StringUtils.hasText(errorLog)) {
            execution.setErrorLog(errorLog);
        }
        if (runtimeClusterId != null) {
            execution.setRuntimeClusterId(runtimeClusterId);
        }
        if (StringUtils.hasText(operatorStatusSnapshot)) {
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

    public List<FlinkJobExecution> listCleanupCandidates(int limit) {
        LocalDateTime now = LocalDateTime.now();
        return this.list(new LambdaQueryWrapper<FlinkJobExecution>()
                .and(wrapper -> wrapper
                        .in(FlinkJobExecution::getCleanupStatus, CleanupStatus.PENDING.value(), CleanupStatus.FAILED.value())
                        .or(stale -> stale
                                .eq(FlinkJobExecution::getCleanupStatus, CleanupStatus.CLEANING.value())
                                .lt(FlinkJobExecution::getCleanupClaimedAt, now.minusMinutes(5))))
                .le(FlinkJobExecution::getCleanupAfter, now)
                .orderByAsc(FlinkJobExecution::getCleanupAfter)
                .last("LIMIT " + Math.max(1, limit)));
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

    public List<FlinkJobExecution> listByJob(Long jobId, Long tenantId, int limit) {
        return this.list(new LambdaQueryWrapper<FlinkJobExecution>()
                .eq(FlinkJobExecution::getJobId, jobId)
                .eq(FlinkJobExecution::getTenantId, tenantId)
                .orderByDesc(FlinkJobExecution::getId)
                .last("LIMIT " + Math.max(1, limit)));
    }

    public List<FlinkJobExecution> listPrunableByJob(Long jobId, Long tenantId, int retention) {
        List<Long> retainedIds = listByJob(jobId, tenantId, retention).stream()
                .map(FlinkJobExecution::getId)
                .toList();
        LambdaQueryWrapper<FlinkJobExecution> query = new LambdaQueryWrapper<FlinkJobExecution>()
                .eq(FlinkJobExecution::getJobId, jobId)
                .eq(FlinkJobExecution::getTenantId, tenantId);
        if (!retainedIds.isEmpty()) {
            query.notIn(FlinkJobExecution::getId, retainedIds);
        }
        return this.list(query);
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
