package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.flink.client.FlinkRestClient;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.mapper.FlinkSavepointMapper;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.FlinkJobExecution;
import com.rayflow.server.model.entity.FlinkSavepoint;
import com.rayflow.server.model.response.flink.FlinkCheckpointResponse;
import com.rayflow.server.model.response.flink.FlinkSavepointRecordResponse;
import com.rayflow.server.model.response.flink.FlinkSavepointResponse;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
import com.rayflow.server.service.submit.K8sOperatorSavepointService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Map;

/**
 * Flink Savepoint 服务
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class FlinkSavepointService {

    private final FlinkJobService flinkJobService;
    private final FlinkClusterService flinkClusterService;
    private final FlinkSavepointMapper flinkSavepointMapper;
    private final FlinkJobExecutionService flinkJobExecutionService;
    private final SystemDefaultsService systemDefaultsService;
    private final K8sOperatorApplicationSubmitter k8sOperatorApplicationSubmitter;
    private final K8sOperatorSavepointService k8sOperatorSavepointService;
    private final RayflowFlinkProperties flinkProperties;

    @Transactional
    public FlinkSavepointResponse trigger(Long jobId, String targetDirectory, boolean cancelJob) {
        FlinkJob job = flinkJobService.getRequired(jobId);
        // Serialize triggers for the same job so the pending-record check and the
        // Operator/Flink request correlation cannot race with another request.
        FlinkJob lockedJob = flinkJobService.getOne(com.baomidou.mybatisplus.core.toolkit.Wrappers.<FlinkJob>lambdaQuery()
                .eq(FlinkJob::getId, job.getId())
                .eq(FlinkJob::getTenantId, job.getTenantId())
                .last("LIMIT 1 FOR UPDATE"));
        if (lockedJob == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        job = lockedJob;
        Long pendingCount = flinkSavepointMapper.selectCount(
                com.baomidou.mybatisplus.core.toolkit.Wrappers.<FlinkSavepoint>lambdaQuery()
                        .eq(FlinkSavepoint::getJobId, job.getId())
                        .eq(FlinkSavepoint::getTenantId, job.getTenantId())
                        .in(FlinkSavepoint::getStatus, "TRIGGERED", "SUSPENDING", "TRIGGERING"));
        if (pendingCount != null && pendingCount > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "当前作业已有正在执行的 Savepoint，请等待完成后重试");
        }
        FlinkCluster cluster = resolveRuntimeCluster(job);
        Map<String, Object> response;
        if (FlinkK8sMode.isApplication(cluster)) {
            targetDirectory = null;
            if (job.getK8sDeploymentName() == null || job.getK8sDeploymentName().isBlank()) {
                throw new BusinessException(ResultCode.FLINK_SAVEPOINT_FAILED);
            }
            K8sOperatorSavepointService.OperatorSavepointTrigger trigger =
                    k8sOperatorSavepointService.triggerSavepoint(cluster, job.getK8sDeploymentName(), cancelJob);
            response = Map.of(
                    "request-id", trigger.requestId(),
                    "status", trigger.status()
            );
        } else {
            if (job.getFlinkJobId() == null || job.getFlinkJobId().isBlank()) {
                throw new BusinessException(ResultCode.FLINK_SAVEPOINT_FAILED);
            }
            response = new FlinkRestClient(
                    cluster.getAddress(),
                    flinkProperties.restConnectTimeoutMs(),
                    flinkProperties.restReadTimeoutMs())
                    .triggerSavepoint(job.getFlinkJobId(), targetDirectory, cancelJob);
        }
        FlinkSavepoint savepoint = new FlinkSavepoint();
        savepoint.setJobId(job.getId());
        savepoint.setJobName(job.getJobName());
        savepoint.setFlinkJobId(job.getFlinkJobId());
        savepoint.setRequestId(readString(response, "request-id"));
        savepoint.setLocation(readString(response, "location"));
        savepoint.setTargetDirectory(targetDirectory);
        savepoint.setCancelJob(cancelJob);
        savepoint.setStatus("TRIGGERED");
        savepoint.setTriggerMessage(readString(response, "status"));
        savepoint.setTenantId(job.getTenantId());
        savepoint.setProjectId(job.getProjectId());
        flinkSavepointMapper.insert(savepoint);
        pruneByJob(job.getId(), job.getTenantId(), systemDefaultsService.savepointRetention(job.getTenantId()));
        return FlinkSavepointResponse.from(savepoint.getId(), job.getFlinkJobId(), targetDirectory, cancelJob, response);
    }

    public List<FlinkSavepointRecordResponse> listByJob(Long jobId) {
        FlinkJob job = flinkJobService.getRequired(jobId);
        FlinkCluster cluster = resolveRuntimeCluster(job);
        if (FlinkK8sMode.isApplication(cluster)) {
            syncLatestK8sSavepoint(job, cluster);
        } else {
            syncStandaloneSavepoints(job, cluster);
        }
        int retention = systemDefaultsService.savepointRetention(job.getTenantId());
        return flinkSavepointMapper.selectList(com.baomidou.mybatisplus.core.toolkit.Wrappers.<FlinkSavepoint>lambdaQuery()
                        .eq(FlinkSavepoint::getJobId, job.getId())
                        .eq(FlinkSavepoint::getTenantId, job.getTenantId())
                        .orderByDesc(FlinkSavepoint::getId)
                        .last("LIMIT " + retention))
                .stream()
                .map(FlinkSavepointRecordResponse::from)
                .toList();
    }

    @Scheduled(fixedDelayString = "${rayflow.flink.savepoint-sync-delay-ms:10000}")
    public void syncPendingSavepoints() {
        List<Long> jobIds = flinkSavepointMapper.selectList(
                        com.baomidou.mybatisplus.core.toolkit.Wrappers.<FlinkSavepoint>lambdaQuery()
                                .select(FlinkSavepoint::getJobId)
                                .in(FlinkSavepoint::getStatus, "TRIGGERED", "SUSPENDING", "TRIGGERING"))
                .stream()
                .map(FlinkSavepoint::getJobId)
                .filter(java.util.Objects::nonNull)
                .distinct()
                .toList();
        for (Long jobId : jobIds) {
            try {
                FlinkJob job = flinkJobService.getById(jobId);
                if (job == null || job.getTenantId() == null) continue;
                FlinkCluster cluster = resolveRuntimeCluster(job);
                if (FlinkK8sMode.isApplication(cluster)) syncLatestK8sSavepoint(job, cluster);
                else syncStandaloneSavepoints(job, cluster);
            } catch (Exception e) {
                log.debug("Pending Savepoint sync deferred: jobId={}, error={}", jobId, e.getMessage());
            }
        }
    }

    private void syncLatestK8sSavepoint(FlinkJob job, FlinkCluster cluster) {
        String deploymentName = job.getK8sDeploymentName();
        if (deploymentName == null || deploymentName.isBlank()) {
            deploymentName = flinkJobExecutionService.listSummaryByJob(job.getId(), job.getTenantId(), 1).stream()
                    .map(execution -> execution.getK8sDeploymentName())
                    .filter(value -> value != null && !value.isBlank())
                    .findFirst()
                    .orElse(null);
        }
        FlinkSavepoint pending = flinkSavepointMapper.selectOne(
                com.baomidou.mybatisplus.core.toolkit.Wrappers.<FlinkSavepoint>lambdaQuery()
                        .eq(FlinkSavepoint::getJobId, job.getId())
                        .eq(FlinkSavepoint::getTenantId, job.getTenantId())
                        .in(FlinkSavepoint::getStatus, "TRIGGERED", "SUSPENDING", "TRIGGERING")
                        .orderByDesc(FlinkSavepoint::getId)
                        .last("LIMIT 1"));
        if (pending == null) {
            return;
        }
        K8sOperatorSavepointService.OperatorSavepointStatus status =
                k8sOperatorSavepointService.getLatestSavepoint(
                        cluster, deploymentName, pending.getRequestId(), Boolean.TRUE.equals(pending.getCancelJob()));
        if (status == null) {
            return;
        }
        if (status.requestId() != null
                && !status.requestId().isBlank()
                && pending.getRequestId() != null
                && !status.requestId().equals(pending.getRequestId())) {
            return;
        }
        if ("COMPLETED".equalsIgnoreCase(status.status())
                && status.location() != null
                && !status.location().isBlank()) {
            pending.setLocation(status.location());
            pending.setStatus("COMPLETED");
            pending.setTriggerMessage("Operator Savepoint completed");
        } else if ("FAILED".equalsIgnoreCase(status.status())) {
            pending.setStatus("FAILED");
            pending.setTriggerMessage("Operator Savepoint failed");
        } else {
            return;
        }
        flinkSavepointMapper.updateById(pending);
    }

    @SuppressWarnings("unchecked")
    private void syncStandaloneSavepoints(FlinkJob job, FlinkCluster cluster) {
        List<FlinkSavepoint> pending = flinkSavepointMapper.selectList(
                com.baomidou.mybatisplus.core.toolkit.Wrappers.<FlinkSavepoint>lambdaQuery()
                        .eq(FlinkSavepoint::getJobId, job.getId())
                        .eq(FlinkSavepoint::getTenantId, job.getTenantId())
                        .in(FlinkSavepoint::getStatus, "TRIGGERED", "TRIGGERING")
                        .orderByDesc(FlinkSavepoint::getId));
        if (pending.isEmpty()) return;
        FlinkRestClient client = new FlinkRestClient(
                cluster.getAddress(), flinkProperties.restConnectTimeoutMs(), flinkProperties.restReadTimeoutMs());
        for (FlinkSavepoint savepoint : pending) {
            if (savepoint.getFlinkJobId() == null || savepoint.getRequestId() == null) continue;
            try {
                Map<String, Object> response = client.getSavepointStatus(savepoint.getFlinkJobId(), savepoint.getRequestId());
                Map<String, Object> status = response.get("status") instanceof Map<?, ?> value
                        ? (Map<String, Object>) value : Map.of();
                String statusId = readString(status, "id");
                if (!"COMPLETED".equalsIgnoreCase(statusId)) continue;
                Map<String, Object> operation = response.get("operation") instanceof Map<?, ?> value
                        ? (Map<String, Object>) value : Map.of();
                String location = readString(operation, "location");
                if (location != null && !location.isBlank()) {
                    savepoint.setLocation(location);
                    savepoint.setStatus("COMPLETED");
                    savepoint.setTriggerMessage("Flink Savepoint completed");
                } else {
                    savepoint.setStatus("FAILED");
                    savepoint.setTriggerMessage(String.valueOf(operation.getOrDefault("failure-cause", "Flink Savepoint failed")));
                }
                flinkSavepointMapper.updateById(savepoint);
            } catch (Exception e) {
                // Keep the request pending when the JobManager is temporarily unavailable.
                log.debug("Standalone Savepoint sync deferred: jobId={}, requestId={}, error={}",
                        job.getId(), savepoint.getRequestId(), e.getMessage());
            }
        }
    }

    private void pruneByJob(Long jobId, Long tenantId, int retention) {
        List<Long> retainedIds = flinkSavepointMapper.selectList(com.baomidou.mybatisplus.core.toolkit.Wrappers.<FlinkSavepoint>lambdaQuery()
                        .select(FlinkSavepoint::getId)
                        .eq(FlinkSavepoint::getJobId, jobId)
                        .eq(FlinkSavepoint::getTenantId, tenantId)
                        .orderByDesc(FlinkSavepoint::getId)
                        .last("LIMIT " + Math.max(1, retention)))
                .stream()
                .map(FlinkSavepoint::getId)
                .toList();
        var query = com.baomidou.mybatisplus.core.toolkit.Wrappers.<FlinkSavepoint>lambdaQuery()
                .eq(FlinkSavepoint::getJobId, jobId)
                .eq(FlinkSavepoint::getTenantId, tenantId);
        if (!retainedIds.isEmpty()) {
            query.notIn(FlinkSavepoint::getId, retainedIds);
        }
        flinkSavepointMapper.delete(query);
    }

    public FlinkCheckpointResponse getCheckpoints(Long jobId) {
        FlinkJob job = flinkJobService.getRequired(jobId);
        FlinkCluster cluster = resolveRuntimeCluster(job);
        if (FlinkK8sMode.isApplication(cluster)) {
            return getK8sCheckpoints(job, cluster);
        }
        if (job.getFlinkJobId() == null || job.getFlinkJobId().isBlank()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink Job ID 为空，无法查询 Checkpoint");
        }
        Map<String, Object> response = new FlinkRestClient(
                cluster.getAddress(),
                flinkProperties.restConnectTimeoutMs(),
                flinkProperties.restReadTimeoutMs())
                .getJobCheckpoints(job.getFlinkJobId());
        return applyCheckpointRetention(job, FlinkCheckpointResponse.from(job.getFlinkJobId(), response));
    }

    private FlinkCheckpointResponse getK8sCheckpoints(FlinkJob job, FlinkCluster cluster) {
        String deploymentName = job.getK8sDeploymentName();
        if (deploymentName == null || deploymentName.isBlank()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "FlinkDeployment 名称为空，无法查询 K8s 作业 Checkpoint");
        }
        String operatorJobId = k8sOperatorApplicationSubmitter.getRuntimeJobId(cluster, deploymentName);
        try (K8sOperatorApplicationSubmitter.RestPortForward forward =
                     k8sOperatorApplicationSubmitter.openRestPortForward(cluster, deploymentName)) {
            FlinkRestClient restClient = new FlinkRestClient(
                    forward.baseUrl(),
                    flinkProperties.restConnectTimeoutMs(),
                    flinkProperties.restReadTimeoutMs());
            String runtimeJobId = operatorJobId;
            if (runtimeJobId == null || runtimeJobId.isBlank()) {
                runtimeJobId = restClient.findLatestJobIdByName(job.getJobName());
            }
            if (runtimeJobId == null || runtimeJobId.isBlank()) {
                runtimeJobId = restClient.findSingleJobId();
            }
            if (runtimeJobId == null || runtimeJobId.isBlank()) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                        "未在 K8s Flink REST Service 中找到可查询的 Flink Job");
            }
            Map<String, Object> response = restClient.getJobCheckpoints(runtimeJobId);
            return applyCheckpointRetention(job, FlinkCheckpointResponse.from(runtimeJobId, response));
        }
    }

    private FlinkCheckpointResponse applyCheckpointRetention(FlinkJob job, FlinkCheckpointResponse response) {
        int retention = systemDefaultsService.checkpointRetention(job.getTenantId());
        List<Map<String, Object>> history = response.getHistory();
        if (history != null && history.size() > retention) {
            response.setHistory(List.copyOf(history.subList(0, retention)));
        }
        return response;
    }

    private FlinkCluster resolveRuntimeCluster(FlinkJob job) {
        FlinkJobExecution execution = flinkJobExecutionService.getCurrentRuntimeReference(job);
        if (execution != null) {
            if (execution.getFlinkJobId() != null && !execution.getFlinkJobId().isBlank()) {
                job.setFlinkJobId(execution.getFlinkJobId());
            }
            if (execution.getK8sDeploymentName() != null && !execution.getK8sDeploymentName().isBlank()) {
                job.setK8sDeploymentName(execution.getK8sDeploymentName());
            }
        }
        Long clusterId = execution == null ? job.getClusterId()
                : flinkJobExecutionService.resolveRuntimeClusterId(execution, job.getClusterId());
        if (clusterId == null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "当前执行没有可用的 Flink 运行时");
        }
        return flinkClusterService.getRequiredForTenant(clusterId, job.getTenantId());
    }


    private static String readString(Map<String, Object> source, String key) {
        Object value = source == null ? null : source.get(key);
        return value == null ? null : String.valueOf(value);
    }
}
