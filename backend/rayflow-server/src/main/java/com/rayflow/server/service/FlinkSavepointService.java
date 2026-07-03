package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.flink.client.FlinkRestClient;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.response.flink.FlinkSavepointResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.util.Map;

/**
 * Flink Savepoint 服务
 */
@Service
@RequiredArgsConstructor
public class FlinkSavepointService {

    private final FlinkJobService flinkJobService;
    private final FlinkClusterService flinkClusterService;

    @Value("${rayflow.flink.rest-connect-timeout-ms:3000}")
    private int connectTimeoutMs;

    @Value("${rayflow.flink.rest-read-timeout-ms:10000}")
    private int readTimeoutMs;

    public FlinkSavepointResponse trigger(Long jobId, String targetDirectory, boolean cancelJob) {
        FlinkJob job = flinkJobService.getRequired(jobId);
        if (job.getFlinkJobId() == null || job.getFlinkJobId().isBlank()) {
            throw new BusinessException(ResultCode.FLINK_SAVEPOINT_FAILED);
        }
        FlinkCluster cluster = flinkClusterService.getRequired(job.getClusterId());
        Map<String, Object> response = new FlinkRestClient(cluster.getAddress(), connectTimeoutMs, readTimeoutMs)
                .triggerSavepoint(job.getFlinkJobId(), targetDirectory, cancelJob);
        return FlinkSavepointResponse.from(job.getFlinkJobId(), targetDirectory, cancelJob, response);
    }
}
