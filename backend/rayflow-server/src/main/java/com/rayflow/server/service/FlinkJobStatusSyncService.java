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
    private final RayflowFlinkProperties flinkProperties;

    public FlinkJob syncJobStatus(FlinkJob job) {
        if (job.getFlinkJobId() == null || job.getFlinkJobId().isBlank() || job.getClusterId() == null) {
            return job;
        }
        FlinkCluster cluster = flinkClusterService.getRequired(job.getClusterId());
        return syncJobStatus(job, cluster);
    }

    public FlinkJob syncJobStatusForTenant(FlinkJob job, Long tenantId) {
        if (job.getFlinkJobId() == null || job.getFlinkJobId().isBlank() || job.getClusterId() == null) {
            return job;
        }
        FlinkCluster cluster = flinkClusterService.getRequiredForTenant(job.getClusterId(), tenantId);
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
            if (!FlinkJobStatus.isActive(execution.getStatus()) || !StringUtils.hasText(execution.getFlinkJobId())) {
                continue;
            }
            try {
                RuntimeStatus runtimeStatus = readRuntimeStatus(cluster, execution.getFlinkJobId());
                if (runtimeStatus == null || runtimeStatus.status().equalsIgnoreCase(execution.getStatus())) {
                    continue;
                }
                syncExecutionStatus(execution.getId(), cluster, runtimeStatus);
                if (execution.getId().equals(job.getCurrentExecutionId())) {
                    updateCurrentJobFromObservedStatus(job, runtimeStatus);
                }
                changed = true;
            } catch (Exception e) {
                log.warn("Failed to sync Flink execution status, executionId={}, flinkJobId={}: {}",
                        execution.getId(), execution.getFlinkJobId(), e.getMessage());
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
            if (!StringUtils.hasText(job.getFlinkJobId())) {
                return job;
            }

            RuntimeStatus runtimeStatus = readRuntimeStatus(cluster, job.getFlinkJobId());
            if (runtimeStatus == null) {
                return job;
            }
            syncExecutionStatus(job.getCurrentExecutionId(), cluster, runtimeStatus);
            boolean statusChanged = !runtimeStatus.status().equals(job.getStatus());
            boolean clearCurrentFlinkJobId = shouldClearCurrentFlinkJobId(runtimeStatus.status(), job.getFlinkJobId());
            if (statusChanged || clearCurrentFlinkJobId) {
                String previousStatus = job.getStatus();
                String currentFlinkJobId = job.getFlinkJobId();
                if (!updateObservedJobRuntimeState(job, currentFlinkJobId, runtimeStatus.status(), clearCurrentFlinkJobId)) {
                    return flinkJobMapper.selectById(job.getId());
                }
                job.setStatus(runtimeStatus.status());
                if (clearCurrentFlinkJobId) {
                    job.setFlinkJobId(null);
                }
                log.info("Job status synced: id={}, flinkJobId={}, newStatus={}", job.getId(), currentFlinkJobId, runtimeStatus.status());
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
            return new RuntimeStatus(status.status(), status.errorLog(), status.statusSnapshot());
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
        return new RuntimeStatus(mappedState, errorLog, null);
    }

    private void syncExecutionStatus(Long executionId, FlinkCluster cluster, RuntimeStatus runtimeStatus) {
        if (FlinkK8sMode.isApplication(cluster)) {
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

    private void updateCurrentJobFromObservedStatus(FlinkJob job, RuntimeStatus runtimeStatus) {
        boolean statusChanged = !runtimeStatus.status().equals(job.getStatus());
        boolean clearCurrentFlinkJobId = shouldClearCurrentFlinkJobId(runtimeStatus.status(), job.getFlinkJobId());
        if (statusChanged || clearCurrentFlinkJobId) {
            String previousStatus = job.getStatus();
            String currentFlinkJobId = job.getFlinkJobId();
            if (updateObservedJobRuntimeState(job, currentFlinkJobId, runtimeStatus.status(), clearCurrentFlinkJobId)) {
                job.setStatus(runtimeStatus.status());
                if (clearCurrentFlinkJobId) {
                    job.setFlinkJobId(null);
                }
                if (statusChanged) {
                    flinkJobAlertService.notifyStatusChange(job, previousStatus, runtimeStatus.status(), currentFlinkJobId, runtimeStatus.errorLog());
                }
            }
        }
    }

    private boolean updateObservedJobRuntimeState(
            FlinkJob job,
            String expectedFlinkJobId,
            String status,
            boolean clearCurrentFlinkJobId) {
        LambdaUpdateWrapper<FlinkJob> update = new LambdaUpdateWrapper<FlinkJob>()
                .eq(FlinkJob::getId, job.getId())
                .eq(FlinkJob::getCurrentExecutionId, job.getCurrentExecutionId())
                .eq(FlinkJob::getFlinkJobId, expectedFlinkJobId)
                .set(FlinkJob::getStatus, status);
        if (clearCurrentFlinkJobId) {
            update.set(FlinkJob::getFlinkJobId, null);
        }
        return flinkJobMapper.update(null, update) == 1;
    }

    private static boolean shouldClearCurrentFlinkJobId(String status, String flinkJobId) {
        return StringUtils.hasText(flinkJobId) && FlinkJobStatus.isTerminal(status);
    }

    private record RuntimeStatus(String status, String errorLog, String operatorStatusSnapshot) {
    }
}
