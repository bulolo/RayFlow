package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.rayflow.flink.client.FlinkRestClient;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.mapper.FlinkJobMapper;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.FlinkJobExecution;
import com.rayflow.server.model.enums.FlinkJobStatus;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
import com.rayflow.server.service.submit.K8sOperatorJobPolicy;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * Flink 作业状态后台监控服务
 * <p>
 * 参考 StreamPark FlinkAppHttpWatcher 的设计，后端主动定时轮询所有 RUNNING 状态的 Flink 作业，
 * 通过 Flink REST API 同步真实运行状态到数据库。这样：
 * <ul>
 *   <li>前端列表查询只需读数据库，零延迟</li>
 *   <li>即使没有用户在线，状态也能及时更新</li>
 *   <li>为后续告警通知预留了扩展点</li>
 * </ul>
 */
@Slf4j
@Component
public class FlinkJobStatusWatcher {

    private final FlinkJobMapper flinkJobMapper;
    private final FlinkClusterService flinkClusterService;
    private final FlinkJobExecutionService flinkJobExecutionService;
    private final FlinkJobAlertService flinkJobAlertService;
    private final FlinkJobFailureDiagnosisService flinkJobFailureDiagnosisService;
    private final K8sOperatorApplicationSubmitter k8sOperatorApplicationSubmitter;
    private final RayflowFlinkProperties flinkProperties;

    private ScheduledExecutorService scheduler;

    /** 集群地址缓存，避免每次都查数据库 */
    private final Map<Long, FlinkCluster> clusterCache = new ConcurrentHashMap<>();

    public FlinkJobStatusWatcher(FlinkJobMapper flinkJobMapper,
                                 FlinkClusterService flinkClusterService,
                                 FlinkJobExecutionService flinkJobExecutionService,
                                 FlinkJobAlertService flinkJobAlertService,
                                 FlinkJobFailureDiagnosisService flinkJobFailureDiagnosisService,
                                 K8sOperatorApplicationSubmitter k8sOperatorApplicationSubmitter,
                                 RayflowFlinkProperties flinkProperties) {
        this.flinkJobMapper = flinkJobMapper;
        this.flinkClusterService = flinkClusterService;
        this.flinkJobExecutionService = flinkJobExecutionService;
        this.flinkJobAlertService = flinkJobAlertService;
        this.flinkJobFailureDiagnosisService = flinkJobFailureDiagnosisService;
        this.k8sOperatorApplicationSubmitter = k8sOperatorApplicationSubmitter;
        this.flinkProperties = flinkProperties;
    }

    @PostConstruct
    public void start() {
        scheduler = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "flink-job-status-watcher");
            t.setDaemon(true);
            return t;
        });
        int watchIntervalSeconds = flinkProperties.watcher().intervalSeconds();
        scheduler.scheduleWithFixedDelay(this::doWatch, 10, watchIntervalSeconds, TimeUnit.SECONDS);
        log.info("[FlinkJobStatusWatcher] started, interval={}s", watchIntervalSeconds);
    }

    @PreDestroy
    public void stop() {
        if (scheduler != null && !scheduler.isShutdown()) {
            scheduler.shutdownNow();
            log.info("[FlinkJobStatusWatcher] stopped");
        }
    }

    /**
     * 核心轮询方法：查询所有 RUNNING 状态的作业，逐个同步 Flink 运行时状态
     */
    private void doWatch() {
        try {
            List<FlinkJob> runningJobs = flinkJobMapper.selectList(
                    new LambdaQueryWrapper<FlinkJob>()
                            .in(FlinkJob::getStatus, FlinkJobStatus.RUNNING.value(), FlinkJobStatus.SUBMITTING.value())
                            .isNotNull(FlinkJob::getClusterId)
            );

            if (runningJobs.isEmpty()) {
                return;
            }

            log.debug("[FlinkJobStatusWatcher] watching {} running jobs", runningJobs.size());

            for (FlinkJob job : runningJobs) {
                try {
                    syncSingleJob(job);
                } catch (Exception e) {
                    log.warn("[FlinkJobStatusWatcher] failed to sync job id={}, flinkJobId={}, k8sDeploymentName={}: {}",
                            job.getId(), job.getFlinkJobId(), job.getK8sDeploymentName(), e.getMessage());
                }
            }
        } catch (Exception e) {
            log.error("[FlinkJobStatusWatcher] watch cycle error: {}", e.getMessage());
        }
    }

    /**
     * 同步单个作业的 Flink 运行时状态
     */
    private void syncSingleJob(FlinkJob job) {
        FlinkCluster cluster = resolveCluster(job.getClusterId());
        if (cluster == null) {
            return;
        }

        String mappedState;
        String errorLog = null;
        String operatorStatusSnapshot = null;
        String runtimeFlinkJobId = job.getFlinkJobId();
        String deploymentName = job.getK8sDeploymentName();
        boolean k8sApplication = FlinkK8sMode.isApplication(cluster);
        if (k8sApplication) {
            boolean recoveringSubmission = !StringUtils.hasText(deploymentName)
                    && FlinkJobStatus.SUBMITTING.is(job.getStatus());
            deploymentName = recoveringSubmission ? K8sOperatorJobPolicy.deploymentName(job) : deploymentName;
            K8sOperatorApplicationSubmitter.OperatorStatus status = k8sOperatorApplicationSubmitter.getStatus(cluster, deploymentName);
            if (status == null || status.status() == null || status.status().isBlank()) {
                return;
            }
            mappedState = status.status();
            runtimeFlinkJobId = StringUtils.hasText(status.runtimeJobId()) ? status.runtimeJobId() : runtimeFlinkJobId;
            errorLog = status.errorLog();
            operatorStatusSnapshot = status.statusSnapshot();
            if (recoveringSubmission) {
                if (FlinkJobStatus.CANCELED.is(mappedState)) {
                    mappedState = FlinkJobStatus.FAILED.value();
                    errorLog = "提交过程被中断，未找到预期的 FlinkDeployment: " + deploymentName;
                } else {
                    job.setFlinkJobId(runtimeFlinkJobId);
                    job.setK8sDeploymentName(deploymentName);
                    flinkJobMapper.updateById(job);
                    FlinkJobExecution execution = flinkJobExecutionService.getSummaryById(job.getCurrentExecutionId());
                    flinkJobExecutionService.markRunning(execution, runtimeFlinkJobId, deploymentName);
                }
            }
        } else {
            if (!StringUtils.hasText(job.getFlinkJobId())) {
                return;
            }
            if (cluster.getAddress() == null) {
                return;
            }
            FlinkRestClient restClient = new FlinkRestClient(
                    cluster.getAddress(),
                    flinkProperties.restConnectTimeoutMs(),
                    flinkProperties.restReadTimeoutMs());
            String flinkState = restClient.getJobState(job.getFlinkJobId());
            if (flinkState == null || flinkState.isBlank()) {
                return;
            }
            mappedState = mapFlinkStatus(flinkState);
            errorLog = FlinkJobStatus.FAILED.is(mappedState) ? restClient.getJobExceptionLog(job.getFlinkJobId()) : null;
        }
        if (k8sApplication && FlinkJobStatus.FAILED.is(mappedState)) {
            errorLog = flinkJobFailureDiagnosisService.resolveFailureLog(
                    cluster,
                    runtimeFlinkJobId,
                    deploymentName,
                    errorLog);
        }

        if (k8sApplication) {
            flinkJobExecutionService.saveRuntimeTracking(job.getCurrentExecutionId(), runtimeFlinkJobId, deploymentName);
            flinkJobExecutionService.syncK8sStatus(
                    job.getCurrentExecutionId(), mappedState, errorLog,
                    cluster.getId(), operatorStatusSnapshot);
        } else {
            flinkJobExecutionService.syncStatus(job.getCurrentExecutionId(), mappedState, errorLog);
        }

        boolean statusChanged = !mappedState.equals(job.getStatus());
        boolean clearCurrentFlinkJobId = shouldClearCurrentFlinkJobId(
                mappedState,
                k8sApplication ? deploymentName : runtimeFlinkJobId);
        boolean trackingChanged = k8sApplication
                && StringUtils.hasText(runtimeFlinkJobId)
                && !runtimeFlinkJobId.equals(job.getFlinkJobId());
        if (statusChanged || clearCurrentFlinkJobId || trackingChanged) {
            String previousStatus = job.getStatus();
            String currentFlinkJobId = job.getFlinkJobId();
            String currentDeploymentName = job.getK8sDeploymentName();
            boolean updated = updateObservedJobState(
                    job,
                    currentFlinkJobId,
                    currentDeploymentName,
                    mappedState,
                    runtimeFlinkJobId,
                    deploymentName,
                    clearCurrentFlinkJobId);
            if (!updated) {
                log.info("[FlinkJobStatusWatcher] ignored stale status update: id={}, executionId={}, flinkJobId={}, k8sDeploymentName={}, status={}",
                        job.getId(), job.getCurrentExecutionId(), currentFlinkJobId, currentDeploymentName, mappedState);
                return;
            }
            job.setStatus(mappedState);
            if (clearCurrentFlinkJobId) {
                job.setFlinkJobId(null);
                job.setK8sDeploymentName(null);
            } else {
                job.setFlinkJobId(runtimeFlinkJobId);
                job.setK8sDeploymentName(deploymentName);
            }
            log.info("[FlinkJobStatusWatcher] job status synced: id={}, flinkJobId={}, k8sDeploymentName={}, {} -> {}",
                    job.getId(), runtimeFlinkJobId, deploymentName, previousStatus, mappedState);

            if (statusChanged) {
                flinkJobAlertService.notifyStatusChange(job, previousStatus, mappedState, currentFlinkJobId, errorLog);
            }
        }
    }

    private boolean updateObservedJobState(
            FlinkJob job,
            String expectedFlinkJobId,
            String expectedK8sDeploymentName,
            String status,
            String runtimeFlinkJobId,
            String k8sDeploymentName,
            boolean clearCurrentFlinkJobId) {
        LambdaUpdateWrapper<FlinkJob> update = new LambdaUpdateWrapper<FlinkJob>()
                .eq(FlinkJob::getId, job.getId())
                .eq(FlinkJob::getCurrentExecutionId, job.getCurrentExecutionId())
                .set(FlinkJob::getStatus, status);
        if (StringUtils.hasText(expectedK8sDeploymentName) || StringUtils.hasText(k8sDeploymentName)) {
            update.eq(FlinkJob::getK8sDeploymentName, expectedK8sDeploymentName);
        } else {
            update.eq(FlinkJob::getFlinkJobId, expectedFlinkJobId);
        }
        if (clearCurrentFlinkJobId) {
            update.set(FlinkJob::getFlinkJobId, null)
                    .set(FlinkJob::getK8sDeploymentName, null);
        } else {
            if (StringUtils.hasText(runtimeFlinkJobId)) {
                update.set(FlinkJob::getFlinkJobId, runtimeFlinkJobId);
            }
            if (StringUtils.hasText(k8sDeploymentName)) {
                update.set(FlinkJob::getK8sDeploymentName, k8sDeploymentName);
            }
        }
        return flinkJobMapper.update(null, update) == 1;
    }

    /**
     * 从缓存或数据库解析集群信息
     */
    private FlinkCluster resolveCluster(Long clusterId) {
        return clusterCache.computeIfAbsent(clusterId, id -> {
            try {
                return flinkClusterService.getById(id);
            } catch (Exception e) {
                log.warn("[FlinkJobStatusWatcher] failed to resolve cluster id={}: {}", id, e.getMessage());
                return null;
            }
        });
    }

    /**
     * 清除集群缓存（集群配置变更时调用）
     */
    public void invalidateClusterCache(Long clusterId) {
        clusterCache.remove(clusterId);
    }

    public void invalidateAllClusterCache() {
        clusterCache.clear();
    }

    /**
     * Flink 作业运行状态映射函数（与 FlinkJobService 保持一致）
     */
    private static String mapFlinkStatus(String flinkStatus) {
        return FlinkJobStatus.normalizeRuntimeState(flinkStatus);
    }

    private static boolean shouldClearCurrentFlinkJobId(String status, String flinkJobId) {
        return flinkJobId != null && !flinkJobId.isBlank() && isTerminalJobStatus(status);
    }

    private static boolean isTerminalJobStatus(String status) {
        return FlinkJobStatus.isTerminal(status);
    }
}
