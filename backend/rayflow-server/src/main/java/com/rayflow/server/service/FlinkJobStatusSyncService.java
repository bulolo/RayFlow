package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.rayflow.flink.client.FlinkRestClient;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.mapper.FlinkJobMapper;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.FlinkJobExecution;
import com.rayflow.server.model.enums.FlinkJobStatus;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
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
        if (job.getClusterId() == null) {
            return job;
        }
        FlinkCluster cluster = flinkClusterService.getRequired(job.getClusterId());
        if (!hasRuntimeTracking(job, cluster)) {
            return job;
        }
        return syncJobStatus(job, cluster);
    }

    public FlinkJob syncJobStatusForTenant(FlinkJob job, Long tenantId) {
        if (job.getClusterId() == null) {
            return job;
        }
        FlinkCluster cluster = flinkClusterService.getRequiredForTenant(job.getClusterId(), tenantId);
        if (!hasRuntimeTracking(job, cluster)) {
            return job;
        }
        return syncJobStatus(job, cluster);
    }

    public List<FlinkJobExecution> syncActiveExecutions(FlinkJob job, List<FlinkJobExecution> executions, int retention) {
        if (executions == null || executions.isEmpty() || job.getClusterId() == null) {
            return executions;
        }
        FlinkCluster cluster;
        try {
            cluster = flinkClusterService.getRequiredForTenant(job.getClusterId(), job.getTenantId());
        } catch (Exception e) {
            log.warn("Failed to resolve Flink cluster for job executions sync, jobId={}: {}", job.getId(), e.getMessage());
            return executions;
        }
        boolean changed = false;
        for (FlinkJobExecution execution : executions) {
            String trackingId = FlinkK8sMode.isApplication(cluster) ? execution.getK8sDeploymentName() : execution.getFlinkJobId();
            if (!FlinkJobStatus.isActive(execution.getStatus()) || !StringUtils.hasText(trackingId)) {
                continue;
            }
            try {
                RuntimeStatus runtimeStatus = readRuntimeStatus(cluster, trackingId);
                if (runtimeStatus == null || runtimeStatus.status().equalsIgnoreCase(execution.getStatus())) {
                    if (runtimeStatus != null && FlinkK8sMode.isApplication(cluster)) {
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
        return changed ? flinkJobExecutionService.listByJob(job.getId(), job.getTenantId(), retention) : executions;
    }

    private FlinkJob syncJobStatus(FlinkJob job, FlinkCluster cluster) {
        if (cluster == null) {
            return job;
        }
        try {
            FlinkJob currentJob = flinkJobMapper.selectById(job.getId());
            if (currentJob == null || FlinkJobStatus.isTerminal(currentJob.getStatus())) {
                return currentJob == null ? job : currentJob;
            }
            job = currentJob;
            String trackingId = FlinkK8sMode.isApplication(cluster) ? job.getK8sDeploymentName() : job.getFlinkJobId();
            if (!StringUtils.hasText(trackingId)) {
                return job;
            }

            RuntimeStatus runtimeStatus = readRuntimeStatus(cluster, trackingId);
            if (runtimeStatus == null) {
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
                if (!updateObservedJobRuntimeState(job, cluster, currentFlinkJobId, trackingId, runtimeStatus, clearCurrentFlinkJobId)) {
                    return flinkJobMapper.selectById(job.getId());
                }
                job.setStatus(runtimeStatus.status());
                if (clearCurrentFlinkJobId) {
                    job.setFlinkJobId(null);
                    job.setK8sDeploymentName(null);
                } else if (FlinkK8sMode.isApplication(cluster) && StringUtils.hasText(runtimeStatus.flinkJobId())) {
                    job.setFlinkJobId(runtimeStatus.flinkJobId());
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
            return new RuntimeStatus(status.status(), errorLog, status.statusSnapshot(), status.runtimeJobId());
        }
        FlinkRestClient restClient = new FlinkRestClient(
                cluster.getAddress(),
                flinkProperties.restConnectTimeoutMs(),
                flinkProperties.restReadTimeoutMs());
        String flinkState = restClient.getJobState(flinkJobId);
        if (!StringUtils.hasText(flinkState)) {
            return null;
        }
        String mappedState = FlinkJobStatus.normalizeRuntimeState(flinkState);
        String errorLog = FlinkJobStatus.FAILED.is(mappedState) ? restClient.getJobExceptionLog(flinkJobId) : null;
        if (FlinkJobStatus.FAILED.is(mappedState)) {
            errorLog = flinkJobFailureDiagnosisService.resolveFailureLog(cluster, flinkJobId, flinkJobId, errorLog);
        }
        return new RuntimeStatus(mappedState, errorLog, null, flinkJobId);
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
            if (updateObservedJobRuntimeState(job, cluster, currentFlinkJobId, trackingId, runtimeStatus, clearCurrentFlinkJobId)) {
                job.setStatus(runtimeStatus.status());
                if (clearCurrentFlinkJobId) {
                    job.setFlinkJobId(null);
                    job.setK8sDeploymentName(null);
                } else if (FlinkK8sMode.isApplication(cluster) && StringUtils.hasText(runtimeStatus.flinkJobId())) {
                    job.setFlinkJobId(runtimeStatus.flinkJobId());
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
            String trackingId,
            RuntimeStatus runtimeStatus,
            boolean clearCurrentFlinkJobId) {
        LambdaUpdateWrapper<FlinkJob> update = new LambdaUpdateWrapper<FlinkJob>()
                .eq(FlinkJob::getId, job.getId())
                .eq(FlinkJob::getCurrentExecutionId, job.getCurrentExecutionId())
                .set(FlinkJob::getStatus, runtimeStatus.status());
        if (FlinkK8sMode.isApplication(cluster)) {
            update.eq(FlinkJob::getK8sDeploymentName, trackingId);
        } else {
            update.eq(FlinkJob::getFlinkJobId, expectedFlinkJobId);
        }
        if (clearCurrentFlinkJobId) {
            update.set(FlinkJob::getFlinkJobId, null)
                    .set(FlinkJob::getK8sDeploymentName, null);
        } else if (FlinkK8sMode.isApplication(cluster) && StringUtils.hasText(runtimeStatus.flinkJobId())) {
            update.set(FlinkJob::getFlinkJobId, runtimeStatus.flinkJobId());
        }
        return flinkJobMapper.update(null, update) == 1;
    }

    private boolean hasRuntimeTracking(FlinkJob job, FlinkCluster cluster) {
        if (FlinkK8sMode.isApplication(cluster)) {
            return StringUtils.hasText(job.getK8sDeploymentName());
        }
        return StringUtils.hasText(job.getFlinkJobId());
    }

    private static boolean shouldClearCurrentFlinkJobId(String status, String flinkJobId) {
        return StringUtils.hasText(flinkJobId) && FlinkJobStatus.isTerminal(status);
    }

    private record RuntimeStatus(String status, String errorLog, String operatorStatusSnapshot, String flinkJobId) {
    }
}
