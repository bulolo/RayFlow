package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.flink.client.FlinkRestClient;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.mapper.FlinkSavepointMapper;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.FlinkSavepoint;
import com.rayflow.server.model.response.flink.FlinkCheckpointResponse;
import com.rayflow.server.model.response.flink.FlinkSavepointRecordResponse;
import com.rayflow.server.model.response.flink.FlinkSavepointResponse;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Map;

/**
 * Flink Savepoint 服务
 */
@Service
@RequiredArgsConstructor
public class FlinkSavepointService {

    private final FlinkJobService flinkJobService;
    private final FlinkClusterService flinkClusterService;
    private final FlinkSavepointMapper flinkSavepointMapper;
    private final FlinkJobExecutionService flinkJobExecutionService;
    private final SystemDefaultsService systemDefaultsService;
    private final K8sOperatorApplicationSubmitter k8sOperatorApplicationSubmitter;
    private final RayflowFlinkProperties flinkProperties;

    public FlinkSavepointResponse trigger(Long jobId, String targetDirectory, boolean cancelJob) {
        FlinkJob job = flinkJobService.getRequired(jobId);
        if (job.getFlinkJobId() == null || job.getFlinkJobId().isBlank()) {
            throw new BusinessException(ResultCode.FLINK_SAVEPOINT_FAILED);
        }
        FlinkCluster cluster = flinkClusterService.getRequired(job.getClusterId());
        Map<String, Object> response;
        if (FlinkK8sMode.isApplication(cluster)) {
            K8sOperatorApplicationSubmitter.OperatorSavepointTrigger trigger =
                    k8sOperatorApplicationSubmitter.triggerSavepoint(cluster, job.getFlinkJobId(), cancelJob);
            response = Map.of(
                    "request-id", trigger.requestId(),
                    "status", trigger.status()
            );
        } else {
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
        if (savepoint.getLocation() != null && !savepoint.getLocation().isBlank()) {
            job.setSavepointPath(savepoint.getLocation());
            flinkJobService.updateById(job);
        }
        pruneByJob(job.getId(), job.getTenantId(), systemDefaultsService.savepointRetention(job.getTenantId()));
        return FlinkSavepointResponse.from(savepoint.getId(), job.getFlinkJobId(), targetDirectory, cancelJob, response);
    }

    public List<FlinkSavepointRecordResponse> listByJob(Long jobId) {
        FlinkJob job = flinkJobService.getRequired(jobId);
        syncLatestK8sSavepoint(job);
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

    private void syncLatestK8sSavepoint(FlinkJob job) {
        if (job.getClusterId() == null) {
            return;
        }
        FlinkCluster cluster = flinkClusterService.getRequired(job.getClusterId());
        if (!FlinkK8sMode.isApplication(cluster)) {
            return;
        }
        String deploymentName = job.getFlinkJobId();
        if (deploymentName == null || deploymentName.isBlank()) {
            deploymentName = flinkJobExecutionService.listByJob(job.getId(), job.getTenantId(), 1).stream()
                    .map(execution -> execution.getFlinkJobId())
                    .filter(value -> value != null && !value.isBlank())
                    .findFirst()
                    .orElse(null);
        }
        K8sOperatorApplicationSubmitter.OperatorSavepointStatus status =
                k8sOperatorApplicationSubmitter.getLatestSavepoint(cluster, deploymentName);
        if (status == null) {
            return;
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
        if (pending.getLocation() != null && !pending.getLocation().isBlank()) {
            job.setSavepointPath(pending.getLocation());
            flinkJobService.updateById(job);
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
        if (job.getFlinkJobId() == null || job.getFlinkJobId().isBlank()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink Job ID 为空，无法查询 Checkpoint");
        }
        FlinkCluster cluster = flinkClusterService.getRequired(job.getClusterId());
        if (FlinkK8sMode.isApplication(cluster)) {
            return FlinkCheckpointResponse.builder()
                    .flinkJobId(job.getFlinkJobId())
                    .counts(Map.of())
                    .summary(Map.of())
                    .latest(Map.of())
                    .history(List.of())
                    .raw(Map.of("message", "K8s Application 的 Checkpoint 由 Flink Operator 管理，请通过诊断面板查看"))
                    .build();
        }
        Map<String, Object> response = new FlinkRestClient(
                cluster.getAddress(),
                flinkProperties.restConnectTimeoutMs(),
                flinkProperties.restReadTimeoutMs())
                .getJobCheckpoints(job.getFlinkJobId());
        return FlinkCheckpointResponse.from(job.getFlinkJobId(), response);
    }


    private static String readString(Map<String, Object> source, String key) {
        Object value = source == null ? null : source.get(key);
        return value == null ? null : String.valueOf(value);
    }
}
