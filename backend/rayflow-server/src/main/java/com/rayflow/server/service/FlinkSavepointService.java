package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.flink.client.FlinkRestClient;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.mapper.FlinkSavepointMapper;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobExecution;
import com.rayflow.server.model.entity.FlinkSavepoint;
import com.rayflow.server.model.response.flink.FlinkCheckpointResponse;
import com.rayflow.server.model.response.flink.FlinkSavepointRecordResponse;
import com.rayflow.server.model.response.flink.FlinkSavepointResponse;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
import com.rayflow.server.service.submit.K8sOperatorSavepointService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Map;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.time.Duration;
import java.time.LocalDateTime;

/**
 * Flink Savepoint 服务
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class FlinkSavepointService {

    private final JobService jobService;
    private final FlinkClusterService flinkClusterService;
    private final FlinkSavepointMapper flinkSavepointMapper;
    private final JobExecutionService jobExecutionService;
    private final SystemDefaultsService systemDefaultsService;
    private final K8sOperatorApplicationSubmitter k8sOperatorApplicationSubmitter;
    private final K8sOperatorSavepointService k8sOperatorSavepointService;
    private final RayflowFlinkProperties flinkProperties;
    private final JdbcTemplate jdbcTemplate;
    private final ObjectMapper objectMapper;
    @Value("${rayflow.flink.savepoint-pending-timeout-ms:7200000}")
    private long savepointPendingTimeoutMs;

    @Transactional
    public FlinkSavepointResponse trigger(Long jobId, String targetDirectory, boolean cancelJob) {
        Job job = jobService.getRequired(jobId);
        // Serialize triggers for the same job so the pending-record check and the
        // Operator/Flink request correlation cannot race with another request.
        Job lockedJob = jobService.getOne(com.baomidou.mybatisplus.core.toolkit.Wrappers.<Job>lambdaQuery()
                .eq(Job::getId, job.getId())
                .eq(Job::getTenantId, job.getTenantId())
                .last("LIMIT 1 FOR UPDATE"));
        if (lockedJob == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        job = lockedJob;
        FlinkCluster cluster = resolveRuntimeCluster(job);
        if (FlinkK8sMode.isApplication(cluster)) syncLatestK8sSavepoint(job, cluster);
        else syncStandaloneSavepoints(job, cluster);
        Long pendingCount = flinkSavepointMapper.selectCount(
                com.baomidou.mybatisplus.core.toolkit.Wrappers.<FlinkSavepoint>lambdaQuery()
                        .eq(FlinkSavepoint::getJobId, job.getId())
                        .eq(FlinkSavepoint::getTenantId, job.getTenantId())
                        .in(FlinkSavepoint::getStatus, "TRIGGERED", "SUSPENDING", "TRIGGERING"));
        if (pendingCount != null && pendingCount > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "当前作业已有正在执行的 Savepoint，请等待完成后重试");
        }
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
        flinkSavepointMapper.insert(savepoint);
        pruneByJob(job.getId(), job.getTenantId(), systemDefaultsService.savepointRetention(job.getTenantId()));
        return FlinkSavepointResponse.from(savepoint.getId(), job.getFlinkJobId(), targetDirectory, cancelJob, response);
    }

    public List<FlinkSavepointRecordResponse> listByJob(Long jobId) {
        Job job = jobService.getRequired(jobId);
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
                Job job = jobService.getById(jobId);
                if (job == null || job.getTenantId() == null) continue;
                FlinkCluster cluster = resolveRuntimeCluster(job);
                if (FlinkK8sMode.isApplication(cluster)) syncLatestK8sSavepoint(job, cluster);
                else syncStandaloneSavepoints(job, cluster);
            } catch (Exception e) {
                log.debug("Pending Savepoint sync deferred: jobId={}, error={}", jobId, e.getMessage());
            }
        }
    }

    private void syncLatestK8sSavepoint(Job job, FlinkCluster cluster) {
        String deploymentName = job.getK8sDeploymentName();
        if (deploymentName == null || deploymentName.isBlank()) {
            deploymentName = jobExecutionService.listSummaryByJob(job.getId(), job.getTenantId(), 1).stream()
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
            expirePendingSavepoint(pending);
            return;
        }
        if (status.requestId() != null
                && !status.requestId().isBlank()
                && pending.getRequestId() != null
                && !status.requestId().equals(pending.getRequestId())) {
            expirePendingSavepoint(pending);
            return;
        }
        if (isSuccessfulSavepointStatus(status.status())) {
            if (status.location() == null || status.location().isBlank()) {
                pending.setStatus("FAILED");
                pending.setTriggerMessage("Operator Savepoint completed without a location");
                flinkSavepointMapper.updateById(pending);
                return;
            }
            pending.setLocation(status.location());
            pending.setStatus("COMPLETED");
            pending.setTriggerMessage("Operator Savepoint completed");
        } else if (isFailedSavepointStatus(status.status())) {
            pending.setStatus("FAILED");
            pending.setTriggerMessage("Operator Savepoint ended with status: " + status.status());
        } else {
            expirePendingSavepoint(pending);
            return;
        }
        flinkSavepointMapper.updateById(pending);
    }

    @SuppressWarnings("unchecked")
    private void syncStandaloneSavepoints(Job job, FlinkCluster cluster) {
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
            if (expirePendingSavepoint(savepoint)) continue;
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

    private boolean expirePendingSavepoint(FlinkSavepoint savepoint) {
        if (!isSavepointPendingExpired(savepoint.getCreatedAt(), LocalDateTime.now(), savepointPendingTimeoutMs)) {
            return false;
        }
        savepoint.setStatus("FAILED");
        savepoint.setTriggerMessage("Savepoint request timed out after "
                + Duration.ofMillis(savepointPendingTimeoutMs).toHours() + " hours; no terminal result was received");
        flinkSavepointMapper.updateById(savepoint);
        log.warn("Savepoint request timed out: jobId={}, requestId={}, createdAt={}",
                savepoint.getJobId(), savepoint.getRequestId(), savepoint.getCreatedAt());
        return true;
    }

    static boolean isSavepointPendingExpired(LocalDateTime createdAt, LocalDateTime now, long timeoutMs) {
        return createdAt != null && timeoutMs > 0 && !createdAt.isAfter(now)
                && Duration.between(createdAt, now).toMillis() >= timeoutMs;
    }

    static boolean isSuccessfulSavepointStatus(String status) {
        return "COMPLETED".equalsIgnoreCase(status) || "SUCCEEDED".equalsIgnoreCase(status);
    }

    static boolean isFailedSavepointStatus(String status) {
        return status != null && switch (status.trim().toUpperCase(java.util.Locale.ROOT)) {
            case "FAILED", "ERROR", "CANCELED", "CANCELLED", "ABORTED", "REJECTED" -> true;
            default -> false;
        };
    }

    private void pruneByJob(Long jobId, Long tenantId, int retention) {
        flinkSavepointMapper.hardDeleteExpiredTerminalByJob(jobId, tenantId, Math.max(1, retention));
    }

    public FlinkCheckpointResponse getCheckpoints(Long jobId) {
        Job job = jobService.getRequired(jobId);
        FlinkCluster cluster = resolveRuntimeCluster(job);
        if (FlinkK8sMode.isApplication(cluster)) {
            try {
                return getK8sCheckpoints(job, cluster);
            } catch (Exception e) {
                FlinkCheckpointResponse stored = loadPersistedCheckpoints(job);
                if (stored != null) return stored;
                throw e;
            }
        }
        if (job.getFlinkJobId() == null || job.getFlinkJobId().isBlank()) {
            FlinkCheckpointResponse stored = loadPersistedCheckpoints(job);
            if (stored != null) return stored;
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink Job ID 为空，无法查询 Checkpoint");
        }
        try {
            Map<String, Object> response = new FlinkRestClient(
                    cluster.getAddress(),
                    flinkProperties.restConnectTimeoutMs(),
                    flinkProperties.restReadTimeoutMs())
                    .getJobCheckpoints(job.getFlinkJobId());
            return applyCheckpointRetentionAndPersist(job, FlinkCheckpointResponse.from(job.getFlinkJobId(), response));
        } catch (Exception e) {
            FlinkCheckpointResponse stored = loadPersistedCheckpoints(job);
            if (stored != null) return stored;
            throw e;
        }
    }

    private FlinkCheckpointResponse getK8sCheckpoints(Job job, FlinkCluster cluster) {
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
            try {
                Map<String, Object> response = restClient.getJobCheckpoints(runtimeJobId);
                return applyCheckpointRetentionAndPersist(job, FlinkCheckpointResponse.from(runtimeJobId, response));
            } catch (Exception e) {
                FlinkCheckpointResponse stored = loadPersistedCheckpoints(job);
                if (stored != null) return stored;
                throw e;
            }
        }
    }

    /** Capture the last available Checkpoint list before a terminal transition. */
    public void captureCheckpoints(Job job) {
        try {
            JobExecution execution = jobExecutionService.getCurrentRuntimeReference(job);
            if (execution != null) {
                if (execution.getFlinkJobId() != null) job.setFlinkJobId(execution.getFlinkJobId());
                if (execution.getK8sDeploymentName() != null) job.setK8sDeploymentName(execution.getK8sDeploymentName());
            }
            FlinkCluster cluster = resolveRuntimeCluster(job);
            if (FlinkK8sMode.isApplication(cluster)) getK8sCheckpoints(job, cluster);
            else if (job.getFlinkJobId() != null && !job.getFlinkJobId().isBlank()) {
                Map<String, Object> raw = new FlinkRestClient(cluster.getAddress(), flinkProperties.restConnectTimeoutMs(), flinkProperties.restReadTimeoutMs())
                        .getJobCheckpoints(job.getFlinkJobId());
                persistCheckpoints(job, FlinkCheckpointResponse.from(job.getFlinkJobId(), raw));
            }
        } catch (Exception e) {
            log.debug("Checkpoint capture skipped: jobId={}, error={}", job == null ? null : job.getId(), e.getMessage());
        }
    }

    private FlinkCheckpointResponse applyCheckpointRetention(Job job, FlinkCheckpointResponse response) {
        int retention = systemDefaultsService.checkpointHistoryRetention(job.getTenantId());
        List<Map<String, Object>> history = response.getHistory();
        if (history != null && history.size() > retention) {
            response.setHistory(List.copyOf(history.subList(0, retention)));
        }
        return response;
    }

    private FlinkCheckpointResponse applyCheckpointRetentionAndPersist(Job job, FlinkCheckpointResponse response) {
        persistCheckpoints(job, response);
        FlinkCheckpointResponse retained = applyCheckpointRetention(job, response);
        FlinkCheckpointResponse stored = loadPersistedCheckpoints(job);
        if (stored != null && stored.getHistory() != null && !stored.getHistory().isEmpty()) {
            Map<String, Map<String, Object>> merged = new LinkedHashMap<>();
            if (retained.getHistory() != null) {
                for (Map<String, Object> row : retained.getHistory()) {
                    String id = readString(row, "platform_flink_job_id") + ":" + readString(row, "id");
                    if (id != null) merged.put(id, row);
                }
            }
            for (Map<String, Object> row : stored.getHistory()) {
                String id = readString(row, "platform_flink_job_id") + ":" + readString(row, "id");
                if (id != null) merged.putIfAbsent(id, row);
            }
            if (!merged.isEmpty()) {
                List<Map<String, Object>> history = new ArrayList<>(merged.values());
                retained.setHistory(history.subList(0, Math.min(history.size(), systemDefaultsService.checkpointHistoryRetention(job.getTenantId()))));
            }
        }
        return retained;
    }

    private void persistCheckpoints(Job job, FlinkCheckpointResponse response) {
        if (job == null || response == null || response.getHistory() == null) return;
        for (Map<String, Object> checkpoint : response.getHistory()) {
            String checkpointId = readString(checkpoint, "id");
            if (checkpointId == null || checkpointId.isBlank()) continue;
            String storageKey = (response.getFlinkJobId() == null ? "unknown" : response.getFlinkJobId()) + ":" + checkpointId;
            try {
                String json = objectMapper.writeValueAsString(checkpoint);
                jdbcTemplate.update("INSERT INTO rf_flink_checkpoint_history(job_id, tenant_id, execution_id, flink_job_id, checkpoint_id, checkpoint_json) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (job_id, checkpoint_id) DO UPDATE SET checkpoint_json=EXCLUDED.checkpoint_json, flink_job_id=EXCLUDED.flink_job_id, execution_id=EXCLUDED.execution_id, updated_at=CURRENT_TIMESTAMP",
                        job.getId(), job.getTenantId(), job.getCurrentExecutionId(), response.getFlinkJobId(), storageKey, json);
                checkpoint.put("platform_persisted", true);
                checkpoint.put("platform_flink_job_id", response.getFlinkJobId());
            } catch (Exception e) {
                log.warn("Failed to persist Checkpoint: jobId={}, checkpointId={}, error={}", job.getId(), checkpointId, e.getMessage());
            }
        }
        int retention = systemDefaultsService.checkpointHistoryRetention(job.getTenantId());
        jdbcTemplate.update("DELETE FROM rf_flink_checkpoint_history WHERE job_id=? AND tenant_id=? AND checkpoint_json::jsonb ->> 'status' IN ('COMPLETED', 'FAILED') AND id NOT IN (SELECT id FROM rf_flink_checkpoint_history WHERE job_id=? AND tenant_id=? AND checkpoint_json::jsonb ->> 'status' IN ('COMPLETED', 'FAILED') ORDER BY id DESC LIMIT ?)",
                job.getId(), job.getTenantId(), job.getId(), job.getTenantId(), Math.max(1, retention));
    }

    private FlinkCheckpointResponse loadPersistedCheckpoints(Job job) {
        try {
            List<Map<String, Object>> rows = jdbcTemplate.query("SELECT checkpoint_json, flink_job_id FROM rf_flink_checkpoint_history WHERE job_id=? AND tenant_id=? ORDER BY id DESC LIMIT ?",
                    (rs, rowNum) -> {
                        Map<String, Object> row = new LinkedHashMap<>();
                        row.put("json", rs.getString("checkpoint_json"));
                        row.put("flinkJobId", rs.getString("flink_job_id"));
                        return row;
                    }, job.getId(), job.getTenantId(), Math.max(1, systemDefaultsService.checkpointHistoryRetention(job.getTenantId())));
            List<Map<String, Object>> history = new ArrayList<>();
            String flinkJobId = job.getFlinkJobId();
            for (Map<String, Object> row : rows) {
                Map<String, Object> checkpoint = objectMapper.readValue(String.valueOf(row.get("json")), new TypeReference<Map<String, Object>>() {});
                checkpoint.put("platform_persisted", true);
                checkpoint.put("platform_flink_job_id", row.get("flinkJobId"));
                history.add(checkpoint);
                if (flinkJobId == null) flinkJobId = (String) row.get("flinkJobId");
            }
            if (history.isEmpty()) return null;
            Map<String, Object> raw = new LinkedHashMap<>();
            raw.put("history", history);
            raw.put("latest", Map.of("completed", history.get(0)));
            // The database stores retained records, not Flink's lifetime
            // counters. Do not present the retained row count as cumulative
            // success count when the runtime REST endpoint is unavailable.
            raw.put("counts", Map.of());
            return FlinkCheckpointResponse.from(flinkJobId, raw);
        } catch (Exception e) {
            log.debug("Persisted Checkpoint lookup skipped: jobId={}, error={}", job.getId(), e.getMessage());
            return null;
        }
    }

    private FlinkCluster resolveRuntimeCluster(Job job) {
        JobExecution execution = jobExecutionService.getCurrentRuntimeReference(job);
        if (execution != null) {
            if (execution.getFlinkJobId() != null && !execution.getFlinkJobId().isBlank()) {
                job.setFlinkJobId(execution.getFlinkJobId());
            }
            if (execution.getK8sDeploymentName() != null && !execution.getK8sDeploymentName().isBlank()) {
                job.setK8sDeploymentName(execution.getK8sDeploymentName());
            }
        }
        Long clusterId = execution == null ? job.getClusterId()
                : jobExecutionService.resolveRuntimeClusterId(execution, job.getClusterId());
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
