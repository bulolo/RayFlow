package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.rayflow.flink.client.FlinkRestClient;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobExecution;
import com.rayflow.server.model.enums.FlinkExecutionStatus;
import com.rayflow.server.model.enums.JobStatus;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
import com.rayflow.server.service.submit.K8sOperatorJobPolicy;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.Instant;
import java.util.List;

@Slf4j
@Service
@RequiredArgsConstructor
public class JobStatusSyncService {

    private final JobMapper jobMapper;
    private final FlinkClusterService flinkClusterService;
    private final JobExecutionService jobExecutionService;
    private final K8sOperatorApplicationSubmitter k8sOperatorApplicationSubmitter;
    private final JobAlertService jobAlertService;
    private final FlinkJobFailureDiagnosisService flinkJobFailureDiagnosisService;
    private final RayflowFlinkProperties flinkProperties;

    public Job syncJobStatus(Job job) {
        if (job == null || job.getId() == null) {
            return job;
        }
        if (job.getTenantId() != null) {
            return syncJobStatusForTenant(job, job.getTenantId());
        }
        Job currentJob = jobMapper.selectById(job.getId());
        if (currentJob == null) {
            return job;
        }
        JobExecution execution = jobExecutionService.getCurrentRuntimeReference(currentJob);
        Long clusterId = execution == null ? currentJob.getClusterId()
                : jobExecutionService.resolveRuntimeClusterId(execution, currentJob.getClusterId());
        if (clusterId == null) return currentJob;
        applyExecutionTracking(currentJob, execution);
        FlinkCluster cluster = flinkClusterService.getRequired(clusterId);
        return syncJobStatus(currentJob, cluster);
    }

    public Job syncJobStatusForTenant(Job job, Long tenantId) {
        if (job == null || job.getId() == null) {
            return job;
        }
        Job currentJob = jobMapper.selectOne(new LambdaQueryWrapper<Job>()
                .eq(Job::getId, job.getId())
                .eq(Job::getTenantId, tenantId));
        if (currentJob == null) {
            return job;
        }
        JobExecution execution = jobExecutionService.getCurrentRuntimeReference(currentJob);
        Long clusterId = execution == null ? currentJob.getClusterId()
                : jobExecutionService.resolveRuntimeClusterId(execution, currentJob.getClusterId());
        if (clusterId == null) return currentJob;
        applyExecutionTracking(currentJob, execution);
        FlinkCluster cluster = flinkClusterService.getRequiredForTenant(clusterId, tenantId);
        return syncJobStatus(currentJob, cluster);
    }

    public List<JobExecution> syncActiveExecutions(Job job, List<JobExecution> executions, int retention) {
        if (executions == null || executions.isEmpty()) {
            return executions;
        }
        boolean changed = false;
        for (JobExecution execution : executions) {
            FlinkCluster cluster;
            try {
                JobExecution runtimeReference = execution.getRuntimeClusterId() == null
                        ? jobExecutionService.getRuntimeReferenceById(execution.getId()) : execution;
                Long clusterId = runtimeReference == null ? job.getClusterId()
                        : jobExecutionService.resolveRuntimeClusterId(runtimeReference, job.getClusterId());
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
                RuntimeStatus runtimeStatus = readRuntimeStatus(cluster, trackingId, execution.getFlinkJobId());
                if (runtimeStatus == null) {
                    continue;
                }
                notifyRuntimeIncidents(job, execution.getId(), execution.getStatus(), runtimeStatus, execution.getFlinkJobId());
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
                        jobExecutionService.saveRuntimeTracking(execution.getId(), runtimeStatus.flinkJobId(), trackingId);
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
        return changed ? jobExecutionService.listSummaryByJob(job.getId(), job.getTenantId(), retention) : executions;
    }

    private static void applyExecutionTracking(Job job, JobExecution execution) {
        if (execution == null) return;
        if (StringUtils.hasText(execution.getFlinkJobId())) job.setFlinkJobId(execution.getFlinkJobId());
        if (StringUtils.hasText(execution.getK8sDeploymentName())) job.setK8sDeploymentName(execution.getK8sDeploymentName());
    }

    private Job syncJobStatus(Job job, FlinkCluster cluster) {
        if (cluster == null) {
            return job;
        }
        try {
            if (JobStatus.isTerminal(job.getStatus())) {
                return job;
            }
            boolean recoveringK8sSubmission = FlinkK8sMode.isApplication(cluster)
                    && JobStatus.SUBMITTING.is(job.getStatus())
                    && !StringUtils.hasText(job.getK8sDeploymentName());
            String trackingId = recoveringK8sSubmission
                    ? K8sOperatorJobPolicy.deploymentName(job)
                    : runtimeTrackingId(job, cluster);
            if (!StringUtils.hasText(trackingId)) {
                return job;
            }

            RuntimeStatus runtimeStatus = readRuntimeStatus(cluster, trackingId, job.getFlinkJobId());
            if (runtimeStatus == null) {
                return job;
            }
            if (recoveringK8sSubmission && JobStatus.CANCELED.is(runtimeStatus.status())) {
                runtimeStatus = new RuntimeStatus(
                        JobStatus.FAILED.value(),
                        false,
                        "提交过程被中断，未找到预期的 FlinkDeployment: " + trackingId,
                        runtimeStatus.operatorStatusSnapshot(),
                        runtimeStatus.flinkJobId());
            }
            notifyRuntimeIncidents(job, job.getCurrentExecutionId(), job.getStatus(), runtimeStatus, job.getFlinkJobId());
            if (runtimeStatus.restarting()) {
                handleRestartEvent(
                        job,
                        job.getCurrentExecutionId(),
                        job.getStatus(),
                        runtimeStatus,
                        job.getFlinkJobId());
                return job;
            }
            // The watcher runs periodically for active jobs. Capture the current
            // checkpoint list here so a sudden failure/cancel still has a recent
            // platform-side history even when nobody opened the UI.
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
                    return jobMapper.selectById(job.getId());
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
                    jobAlertService.notifyStatusChange(job, previousStatus, runtimeStatus.status(), currentFlinkJobId, runtimeStatus.errorLog());
                }
            }
        } catch (Exception e) {
            log.warn("Failed to sync Flink job status for job ID={}: {}", job.getId(), e.getMessage());
        }
        return job;
    }

    private RuntimeStatus readRuntimeStatus(FlinkCluster cluster, String trackingId, String knownFlinkJobId) {
        if (FlinkK8sMode.isApplication(cluster)) {
            K8sOperatorApplicationSubmitter.OperatorStatus status = k8sOperatorApplicationSubmitter.getStatus(cluster, trackingId);
            if (status == null || !StringUtils.hasText(status.status())) {
                return null;
            }
            String diagnosisJobId = StringUtils.hasText(status.runtimeJobId()) ? status.runtimeJobId() : knownFlinkJobId;
            Long observedRestartTime = status.restarting() ? System.currentTimeMillis() : null;
            if (JobStatus.RUNNING.is(status.status())) {
                RestartObservation restart = readK8sRestart(cluster, trackingId, diagnosisJobId,
                        status.restarting(), status.errorLog());
                return new RuntimeStatus(status.status(), status.restarting(), restart.errorLog(), status.statusSnapshot(),
                        status.runtimeJobId(), restart.time(), observedRestartTime, status.jobManagerOom(), status.podRestarts());
            }
            String errorLog = JobStatus.FAILED.is(status.status())
                    ? flinkJobFailureDiagnosisService.resolveFailureLog(cluster, diagnosisJobId, trackingId, status.errorLog()) : status.errorLog();
            return new RuntimeStatus(status.status(), status.restarting(), errorLog, status.statusSnapshot(),
                    status.runtimeJobId(), 0L, observedRestartTime, status.jobManagerOom(), status.podRestarts());
        }
        FlinkRestClient restClient = createRestClient(cluster);
        FlinkRestClient.JobRuntimeStatus status;
        try {
            status = restClient.getJobRuntimeStatus(knownFlinkJobId);
        } catch (FlinkRestClient.FlinkJobNotFoundException e) {
            return new RuntimeStatus(
                    JobStatus.FAILED.value(),
                    false,
                    "Flink 集群中已找不到运行作业: " + knownFlinkJobId,
                    null,
                    knownFlinkJobId);
        }
        if (status == null || !StringUtils.hasText(status.state())) {
            return null;
        }
        String mappedState = JobStatus.normalizeRuntimeState(status.state());
        boolean restarting = JobStatus.isRestartingRuntimeState(status.state());
        Long observedRestartTime = restarting ? System.currentTimeMillis() : null;
        String errorLog = JobStatus.FAILED.is(mappedState) || restarting
                ? restClient.getJobExceptionLog(knownFlinkJobId) : null;
        return new RuntimeStatus(mappedState, restarting, errorLog, null, knownFlinkJobId,
                status.restartTime(), observedRestartTime, null, List.of());
    }

    RestartObservation readK8sRestart(
            FlinkCluster cluster, String deploymentName, String flinkJobId, boolean restarting, String errorLog) {
        if (!StringUtils.hasText(flinkJobId)) {
            return new RestartObservation(0L, errorLog);
        }
        try (var forward = k8sOperatorApplicationSubmitter.openRestPortForward(cluster, deploymentName)) {
            FlinkRestClient rest = new FlinkRestClient(forward.baseUrl(),
                    flinkProperties.restConnectTimeoutMs(), flinkProperties.restReadTimeoutMs());
            long restartTime = 0L;
            try {
                restartTime = rest.getJobRuntimeDetail(flinkJobId).restartTime();
            } catch (Exception e) {
                log.debug("Failed to read Flink restart timestamp: deployment={}, flinkJobId={}, error={}",
                        deploymentName, flinkJobId, e.getMessage());
            }
            if (restarting && !StringUtils.hasText(errorLog)) {
                errorLog = rest.getJobExceptionLog(flinkJobId);
            }
            return new RestartObservation(restartTime, errorLog);
        } catch (Exception e) {
            log.debug("Failed to read Flink restart details: deployment={}, flinkJobId={}, error={}",
                    deploymentName, flinkJobId, e.getMessage());
        }
        return new RestartObservation(0L, errorLog);
    }

    private void notifyRuntimeIncidents(
            Job job, Long executionId, String previousStatus, RuntimeStatus runtimeStatus, String flinkJobId) {
        if (executionId == null) {
            return;
        }
        String runtimeJobId = StringUtils.hasText(runtimeStatus.flinkJobId()) ? runtimeStatus.flinkJobId() : flinkJobId;
        String observedStatus = runtimeStatus.restarting() ? "RESTARTING" : runtimeStatus.status();
        notifyKubernetesIncidents(job, executionId, previousStatus, observedStatus, runtimeJobId, runtimeStatus);
        long flinkRestartTime = runtimeStatus.flinkRestartTime();
        if (flinkRestartTime > 0L && jobExecutionService.claimFlinkRestart(executionId, flinkRestartTime)) {
            String details = "Flink 作业于 " + Instant.ofEpochMilli(flinkRestartTime) + " 进入 RESTARTING。";
            if (StringUtils.hasText(runtimeStatus.errorLog())) {
                details += "\n" + runtimeStatus.errorLog();
            }
            jobAlertService.notifyRuntimeIncident(job, executionId, previousStatus, observedStatus, runtimeJobId,
                    details, JobAlertService.FLINK_RESTART_ALERT);
        }
    }

    private void notifyKubernetesIncidents(Job job, Long executionId, String previousStatus, String observedStatus,
                                           String runtimeJobId, RuntimeStatus runtimeStatus) {
        var oom = runtimeStatus.jobManagerOom();
        var restarts = runtimeStatus.podRestarts();
        if (oom == null && restarts.isEmpty()) return;
        long oomTime = oom == null ? 0L : oom.finishedAt().toEpochMilli();
        long restartTime = restarts.stream().mapToLong(restart -> restart.finishedAt().toEpochMilli()).max().orElse(0L);
        Long previousObservation = jobExecutionService.claimKubernetesObservations(executionId, Math.max(oomTime, restartTime));
        if (previousObservation == null) return;
        if (oom != null && oomTime > previousObservation) {
            jobAlertService.notifyRuntimeIncident(job, executionId, previousStatus, observedStatus, runtimeJobId,
                    "JobManager Pod " + oom.podName() + " 于 " + oom.finishedAt() + " 被 OOMKilled。",
                    JobAlertService.JOB_MANAGER_OOM_ALERT);
        }
        for (var restart : restarts) {
            if (restart.finishedAt().toEpochMilli() <= previousObservation) continue;
            String role = "jobmanager".equals(restart.component()) ? "JobManager" : "TaskManager";
            String reason = StringUtils.hasText(restart.reason()) ? restart.reason() : "未知";
            jobAlertService.notifyRuntimeIncident(job, executionId, previousStatus, observedStatus, runtimeJobId,
                    "%s Pod %s 的 Flink 容器发生重启（累计 %d 次）。上次终止时间：%s，原因：%s。"
                            .formatted(role, restart.podName(), restart.restartCount(), restart.finishedAt(), reason),
                    JobAlertService.POD_RESTART_ALERT);
        }
    }

    private boolean handleRestartEvent(
            Job job,
            Long executionId,
            String previousStatus,
            RuntimeStatus runtimeStatus,
            String flinkJobId) {
        boolean restartTimeAvailable = runtimeStatus.flinkRestartTime() > 0L;
        if (!runtimeStatus.restarting()
                || !jobExecutionService.markRestartingIfChanged(executionId, runtimeStatus.errorLog(),
                        restartTimeAvailable ? null : runtimeStatus.observedRestartTime())) {
            return false;
        }
        if (StringUtils.hasText(runtimeStatus.operatorStatusSnapshot())) {
            jobExecutionService.saveOperatorStatusSnapshot(executionId, runtimeStatus.operatorStatusSnapshot());
        }
        String currentFlinkJobId = StringUtils.hasText(runtimeStatus.flinkJobId())
                ? runtimeStatus.flinkJobId() : flinkJobId;
        if (!restartTimeAvailable) {
            jobAlertService.notifyRestart(job, executionId, previousStatus, currentFlinkJobId, runtimeStatus.errorLog());
        }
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
            jobExecutionService.saveRuntimeTracking(executionId, runtimeStatus.flinkJobId(), trackingId);
            jobExecutionService.syncK8sStatus(
                    executionId,
                    runtimeStatus.status(),
                    runtimeStatus.errorLog(),
                    cluster.getId(),
                    runtimeStatus.operatorStatusSnapshot());
        } else {
            jobExecutionService.syncStatus(executionId, runtimeStatus.status(), runtimeStatus.errorLog());
        }
    }

    private void updateCurrentJobFromObservedStatus(Job job, FlinkCluster cluster, RuntimeStatus runtimeStatus, String trackingId) {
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
                    jobAlertService.notifyStatusChange(job, previousStatus, runtimeStatus.status(), currentFlinkJobId, runtimeStatus.errorLog());
                }
            }
        }
    }

    private boolean updateObservedJobRuntimeState(
            Job job,
            FlinkCluster cluster,
            String expectedFlinkJobId,
            String expectedK8sDeploymentName,
            String trackingId,
            RuntimeStatus runtimeStatus,
            boolean clearCurrentFlinkJobId) {
        LambdaUpdateWrapper<Job> update = new LambdaUpdateWrapper<Job>()
                .eq(Job::getId, job.getId())
                .eq(Job::getCurrentExecutionId, job.getCurrentExecutionId())
                .set(Job::getStatus, runtimeStatus.status());
        if (FlinkK8sMode.isApplication(cluster)) {
            if (StringUtils.hasText(expectedK8sDeploymentName)) {
                update.eq(Job::getK8sDeploymentName, expectedK8sDeploymentName);
            } else {
                update.isNull(Job::getK8sDeploymentName);
            }
        } else {
            update.eq(Job::getFlinkJobId, expectedFlinkJobId);
        }
        if (clearCurrentFlinkJobId) {
            update.set(Job::getFlinkJobId, null)
                    .set(Job::getK8sDeploymentName, null);
        } else if (FlinkK8sMode.isApplication(cluster)) {
            update.set(Job::getK8sDeploymentName, trackingId);
            if (StringUtils.hasText(runtimeStatus.flinkJobId())) {
                update.set(Job::getFlinkJobId, runtimeStatus.flinkJobId());
            }
        }
        return jobMapper.update(null, update) == 1;
    }

    private static String runtimeTrackingId(Job job, FlinkCluster cluster) {
        return FlinkK8sMode.isApplication(cluster) ? job.getK8sDeploymentName() : job.getFlinkJobId();
    }

    private static boolean shouldClearCurrentFlinkJobId(String status, String flinkJobId) {
        return StringUtils.hasText(flinkJobId) && JobStatus.isTerminal(status);
    }

    private record RuntimeStatus(
            String status, boolean restarting, String errorLog, String operatorStatusSnapshot, String flinkJobId,
            long flinkRestartTime, Long observedRestartTime, K8sOperatorApplicationSubmitter.JobManagerOom jobManagerOom,
            List<K8sOperatorApplicationSubmitter.PodRestart> podRestarts) {

        private RuntimeStatus(String status, boolean restarting, String errorLog, String operatorStatusSnapshot, String flinkJobId) {
            this(status, restarting, errorLog, operatorStatusSnapshot, flinkJobId, 0L, null, null, List.of());
        }
    }

    record RestartObservation(long time, String errorLog) {}
}
