package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.rayflow.flink.client.FlinkRestClient;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.mapper.FlinkJobMapper;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.FlinkJobExecution;
import com.rayflow.server.model.enums.FlinkExecutionStatus;
import com.rayflow.server.model.enums.FlinkJobStatus;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
import com.rayflow.server.service.submit.K8sOperatorJobPolicy;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.List;

@Slf4j
@Service
@RequiredArgsConstructor
public class FlinkJobStatusSyncService {

    private final FlinkJobMapper flinkJobMapper;
    private final FlinkClusterService flinkClusterService;
    private final FlinkJobExecutionService flinkJobExecutionService;
    private final K8sOperatorApplicationSubmitter k8sOperatorApplicationSubmitter;
    private final FlinkJobAlertService flinkJobAlertService;
    private final FlinkJobFailureDiagnosisService flinkJobFailureDiagnosisService;
    private final RayflowFlinkProperties flinkProperties;

    public FlinkJob syncJobStatus(FlinkJob job) {
        if (job == null || job.getId() == null) {
            return job;
        }
        if (job.getTenantId() != null) {
            return syncJobStatusForTenant(job, job.getTenantId());
        }
        FlinkJob currentJob = flinkJobMapper.selectById(job.getId());
        if (currentJob == null) {
            return job;
        }
        FlinkJobExecution execution = flinkJobExecutionService.getCurrentRuntimeReference(currentJob);
        Long clusterId = execution == null ? currentJob.getClusterId()
                : flinkJobExecutionService.resolveRuntimeClusterId(execution, currentJob.getClusterId());
        if (clusterId == null) return currentJob;
        applyExecutionTracking(currentJob, execution);
        FlinkCluster cluster = flinkClusterService.getRequired(clusterId);
        return syncJobStatus(currentJob, cluster);
    }

    public FlinkJob syncJobStatusForTenant(FlinkJob job, Long tenantId) {
        if (job == null || job.getId() == null) {
            return job;
        }
        FlinkJob currentJob = flinkJobMapper.selectOne(new LambdaQueryWrapper<FlinkJob>()
                .eq(FlinkJob::getId, job.getId())
                .eq(FlinkJob::getTenantId, tenantId));
        if (currentJob == null) {
            return job;
        }
        FlinkJobExecution execution = flinkJobExecutionService.getCurrentRuntimeReference(currentJob);
        Long clusterId = execution == null ? currentJob.getClusterId()
                : flinkJobExecutionService.resolveRuntimeClusterId(execution, currentJob.getClusterId());
        if (clusterId == null) return currentJob;
        applyExecutionTracking(currentJob, execution);
        FlinkCluster cluster = flinkClusterService.getRequiredForTenant(clusterId, tenantId);
        return syncJobStatus(currentJob, cluster);
    }

    public List<FlinkJobExecution> syncActiveExecutions(FlinkJob job, List<FlinkJobExecution> executions, int retention) {
        if (executions == null || executions.isEmpty()) {
            return executions;
        }
        boolean changed = false;
        for (FlinkJobExecution execution : executions) {
            FlinkCluster cluster;
            try {
                FlinkJobExecution runtimeReference = execution.getRuntimeClusterId() == null
                        ? flinkJobExecutionService.getRuntimeReferenceById(execution.getId()) : execution;
                Long clusterId = runtimeReference == null ? job.getClusterId()
                        : flinkJobExecutionService.resolveRuntimeClusterId(runtimeReference, job.getClusterId());
                if (clusterId == null) continue;
                cluster = flinkClusterService.getRequiredForTenant(clusterId, job.getTenantId());
            } catch (Exception e) {
                log.warn("Failed to resolve Flink cluster for execution, executionId={}: {}", execution.getId(), e.getMessage());
                continue;
            }
            String trackingId = FlinkK8sMode.isApplication(cluster) ? execution.getK8sDeploymentName() : execution.getFlinkJobId();
            if (!FlinkExecutionStatus.isActive(execution.getStatus()) || !StringUtils.hasText(trackingId)) {
                continue;
            }
            try {
                RuntimeStatus runtimeStatus = readRuntimeStatus(cluster, trackingId);
                if (runtimeStatus == null) {
                    continue;
                }
                if (runtimeStatus.restarting()) {
                    changed = handleRestartEvent(
                            job,
                            execution.getId(),
                            execution.getStatus(),
                            runtimeStatus,
                            execution.getFlinkJobId()) || changed;
                    continue;
                }
                if (runtimeStatus.status().equalsIgnoreCase(execution.getStatus())) {
                    if (FlinkK8sMode.isApplication(cluster)) {
                        flinkJobExecutionService.saveRuntimeTracking(execution.getId(), runtimeStatus.flinkJobId(), trackingId);
                        if (StringUtils.hasText(runtimeStatus.flinkJobId())
                                && !runtimeStatus.flinkJobId().equals(execution.getFlinkJobId())) {
                            changed = true;
                        }
                    }
                    continue;
                }
                syncExecutionStatus(execution.getId(), cluster, runtimeStatus, trackingId);
                if (execution.getId().equals(job.getCurrentExecutionId())) {
                    updateCurrentJobFromObservedStatus(job, cluster, runtimeStatus, trackingId);
                }
                changed = true;
            } catch (Exception e) {
                log.warn("Failed to sync Flink execution status, executionId={}, trackingId={}: {}",
                        execution.getId(), trackingId, e.getMessage());
            }
        }
        return changed ? flinkJobExecutionService.listSummaryByJob(job.getId(), job.getTenantId(), retention) : executions;
    }

    private static void applyExecutionTracking(FlinkJob job, FlinkJobExecution execution) {
        if (execution == null) return;
        if (StringUtils.hasText(execution.getFlinkJobId())) job.setFlinkJobId(execution.getFlinkJobId());
        if (StringUtils.hasText(execution.getK8sDeploymentName())) job.setK8sDeploymentName(execution.getK8sDeploymentName());
    }

    private FlinkJob syncJobStatus(FlinkJob job, FlinkCluster cluster) {
        if (cluster == null) {
            return job;
        }
        try {
            if (FlinkJobStatus.isTerminal(job.getStatus())) {
                return job;
            }
            boolean recoveringK8sSubmission = FlinkK8sMode.isApplication(cluster)
                    && FlinkJobStatus.SUBMITTING.is(job.getStatus())
                    && !StringUtils.hasText(job.getK8sDeploymentName());
            String trackingId = recoveringK8sSubmission
                    ? K8sOperatorJobPolicy.deploymentName(job)
                    : runtimeTrackingId(job, cluster);
            if (!StringUtils.hasText(trackingId)) {
                return job;
            }

            RuntimeStatus runtimeStatus = readRuntimeStatus(cluster, trackingId);
            if (runtimeStatus == null) {
                return job;
            }
            if (recoveringK8sSubmission && FlinkJobStatus.CANCELED.is(runtimeStatus.status())) {
                runtimeStatus = new RuntimeStatus(
                        FlinkJobStatus.FAILED.value(),
                        false,
                        "提交过程被中断，未找到预期的 FlinkDeployment: " + trackingId,
                        runtimeStatus.operatorStatusSnapshot(),
                        runtimeStatus.flinkJobId());
            }
            if (runtimeStatus.restarting()) {
                handleRestartEvent(
                        job,
                        job.getCurrentExecutionId(),
                        job.getStatus(),
                        runtimeStatus,
                        job.getFlinkJobId());
                return job;
            }
            syncExecutionStatus(job.getCurrentExecutionId(), cluster, runtimeStatus, trackingId);
            boolean statusChanged = !runtimeStatus.status().equals(job.getStatus());
            boolean clearCurrentFlinkJobId = shouldClearCurrentFlinkJobId(runtimeStatus.status(), trackingId);
            boolean trackingChanged = FlinkK8sMode.isApplication(cluster)
                    && StringUtils.hasText(runtimeStatus.flinkJobId())
                    && !runtimeStatus.flinkJobId().equals(job.getFlinkJobId());
            if (statusChanged || clearCurrentFlinkJobId || trackingChanged) {
                String previousStatus = job.getStatus();
                String currentFlinkJobId = job.getFlinkJobId();
                if (!updateObservedJobRuntimeState(
                        job,
                        cluster,
                        currentFlinkJobId,
                        job.getK8sDeploymentName(),
                        trackingId,
                        runtimeStatus,
                        clearCurrentFlinkJobId)) {
                    return flinkJobMapper.selectById(job.getId());
                }
                job.setStatus(runtimeStatus.status());
                if (clearCurrentFlinkJobId) {
                    job.setFlinkJobId(null);
                    job.setK8sDeploymentName(null);
                } else if (FlinkK8sMode.isApplication(cluster) && StringUtils.hasText(runtimeStatus.flinkJobId())) {
                    job.setFlinkJobId(runtimeStatus.flinkJobId());
                    job.setK8sDeploymentName(trackingId);
                }
                log.info("Job status synced: id={}, flinkJobId={}, k8sDeploymentName={}, newStatus={}",
                        job.getId(), job.getFlinkJobId(), job.getK8sDeploymentName(), runtimeStatus.status());
                if (statusChanged) {
                    flinkJobAlertService.notifyStatusChange(job, previousStatus, runtimeStatus.status(), currentFlinkJobId, runtimeStatus.errorLog());
                }
            }
        } catch (Exception e) {
            log.warn("Failed to sync Flink job status for job ID={}: {}", job.getId(), e.getMessage());
        }
        return job;
    }

    private RuntimeStatus readRuntimeStatus(FlinkCluster cluster, String flinkJobId) {
        if (FlinkK8sMode.isApplication(cluster)) {
            K8sOperatorApplicationSubmitter.OperatorStatus status = k8sOperatorApplicationSubmitter.getStatus(cluster, flinkJobId);
            if (status == null || !StringUtils.hasText(status.status())) {
                return null;
            }
            String errorLog = FlinkJobStatus.FAILED.is(status.status())
                    ? flinkJobFailureDiagnosisService.resolveFailureLog(cluster, status.runtimeJobId(), flinkJobId, status.errorLog())
                    : status.errorLog();
            return new RuntimeStatus(status.status(), status.restarting(), errorLog, status.statusSnapshot(), status.runtimeJobId());
        }
        FlinkRestClient restClient = createRestClient(cluster);
        String flinkState;
        try {
            flinkState = restClient.getJobState(flinkJobId);
        } catch (FlinkRestClient.FlinkJobNotFoundException e) {
            return new RuntimeStatus(
                    FlinkJobStatus.FAILED.value(),
                    false,
                    "Flink 集群中已找不到运行作业: " + flinkJobId,
                    null,
                    flinkJobId);
        }
        if (!StringUtils.hasText(flinkState)) {
            return null;
        }
        String mappedState = FlinkJobStatus.normalizeRuntimeState(flinkState);
        boolean restarting = FlinkJobStatus.isRestartingRuntimeState(flinkState);
        String errorLog = FlinkJobStatus.FAILED.is(mappedState) || restarting
                ? restClient.getJobExceptionLog(flinkJobId) : null;
        return new RuntimeStatus(mappedState, restarting, errorLog, null, flinkJobId);
    }

    private boolean handleRestartEvent(
            FlinkJob job,
            Long executionId,
            String previousStatus,
            RuntimeStatus runtimeStatus,
            String flinkJobId) {
        if (!runtimeStatus.restarting()
                || !flinkJobExecutionService.markRestartingIfChanged(executionId, runtimeStatus.errorLog())) {
            return false;
        }
        if (StringUtils.hasText(runtimeStatus.operatorStatusSnapshot())) {
            flinkJobExecutionService.saveOperatorStatusSnapshot(executionId, runtimeStatus.operatorStatusSnapshot());
        }
        String currentFlinkJobId = StringUtils.hasText(runtimeStatus.flinkJobId())
                ? runtimeStatus.flinkJobId() : flinkJobId;
        flinkJobAlertService.notifyRestart(
                job,
                executionId,
                previousStatus,
                currentFlinkJobId,
                runtimeStatus.errorLog());
        return true;
    }

    FlinkRestClient createRestClient(FlinkCluster cluster) {
        return new FlinkRestClient(
                cluster.getAddress(),
                flinkProperties.restConnectTimeoutMs(),
                flinkProperties.restReadTimeoutMs());
    }

    private void syncExecutionStatus(Long executionId, FlinkCluster cluster, RuntimeStatus runtimeStatus, String trackingId) {
        if (FlinkK8sMode.isApplication(cluster)) {
            flinkJobExecutionService.saveRuntimeTracking(executionId, runtimeStatus.flinkJobId(), trackingId);
            flinkJobExecutionService.syncK8sStatus(
                    executionId,
                    runtimeStatus.status(),
                    runtimeStatus.errorLog(),
                    cluster.getId(),
                    runtimeStatus.operatorStatusSnapshot());
        } else {
            flinkJobExecutionService.syncStatus(executionId, runtimeStatus.status(), runtimeStatus.errorLog());
        }
    }

    private void updateCurrentJobFromObservedStatus(FlinkJob job, FlinkCluster cluster, RuntimeStatus runtimeStatus, String trackingId) {
        boolean statusChanged = !runtimeStatus.status().equals(job.getStatus());
        boolean clearCurrentFlinkJobId = shouldClearCurrentFlinkJobId(runtimeStatus.status(), trackingId);
        boolean trackingChanged = FlinkK8sMode.isApplication(cluster)
                && StringUtils.hasText(runtimeStatus.flinkJobId())
                && !runtimeStatus.flinkJobId().equals(job.getFlinkJobId());
        if (statusChanged || clearCurrentFlinkJobId || trackingChanged) {
            String previousStatus = job.getStatus();
            String currentFlinkJobId = job.getFlinkJobId();
            if (updateObservedJobRuntimeState(
                    job,
                    cluster,
                    currentFlinkJobId,
                    job.getK8sDeploymentName(),
                    trackingId,
                    runtimeStatus,
                    clearCurrentFlinkJobId)) {
                job.setStatus(runtimeStatus.status());
                if (clearCurrentFlinkJobId) {
                    job.setFlinkJobId(null);
                    job.setK8sDeploymentName(null);
                } else if (FlinkK8sMode.isApplication(cluster) && StringUtils.hasText(runtimeStatus.flinkJobId())) {
                    job.setFlinkJobId(runtimeStatus.flinkJobId());
                    job.setK8sDeploymentName(trackingId);
                }
                if (statusChanged) {
                    flinkJobAlertService.notifyStatusChange(job, previousStatus, runtimeStatus.status(), currentFlinkJobId, runtimeStatus.errorLog());
                }
            }
        }
    }

    private boolean updateObservedJobRuntimeState(
            FlinkJob job,
            FlinkCluster cluster,
            String expectedFlinkJobId,
            String expectedK8sDeploymentName,
            String trackingId,
            RuntimeStatus runtimeStatus,
            boolean clearCurrentFlinkJobId) {
        LambdaUpdateWrapper<FlinkJob> update = new LambdaUpdateWrapper<FlinkJob>()
                .eq(FlinkJob::getId, job.getId())
                .eq(FlinkJob::getCurrentExecutionId, job.getCurrentExecutionId())
                .set(FlinkJob::getStatus, runtimeStatus.status());
        if (FlinkK8sMode.isApplication(cluster)) {
            if (StringUtils.hasText(expectedK8sDeploymentName)) {
                update.eq(FlinkJob::getK8sDeploymentName, expectedK8sDeploymentName);
            } else {
                update.isNull(FlinkJob::getK8sDeploymentName);
            }
        } else {
            update.eq(FlinkJob::getFlinkJobId, expectedFlinkJobId);
        }
        if (clearCurrentFlinkJobId) {
            update.set(FlinkJob::getFlinkJobId, null)
                    .set(FlinkJob::getK8sDeploymentName, null);
        } else if (FlinkK8sMode.isApplication(cluster)) {
            update.set(FlinkJob::getK8sDeploymentName, trackingId);
            if (StringUtils.hasText(runtimeStatus.flinkJobId())) {
                update.set(FlinkJob::getFlinkJobId, runtimeStatus.flinkJobId());
            }
        }
        return flinkJobMapper.update(null, update) == 1;
    }

    private static String runtimeTrackingId(FlinkJob job, FlinkCluster cluster) {
        return FlinkK8sMode.isApplication(cluster) ? job.getK8sDeploymentName() : job.getFlinkJobId();
    }

    private static boolean shouldClearCurrentFlinkJobId(String status, String flinkJobId) {
        return StringUtils.hasText(flinkJobId) && FlinkJobStatus.isTerminal(status);
    }

    private record RuntimeStatus(String status, boolean restarting, String errorLog, String operatorStatusSnapshot, String flinkJobId) {
    }
}
