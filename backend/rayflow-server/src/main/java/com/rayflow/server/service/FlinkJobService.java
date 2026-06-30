package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.flink.client.FlinkRestClient;
import com.rayflow.server.mapper.FlinkJobMapper;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJob;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/**
 * Flink 作业服务
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class FlinkJobService extends ServiceImpl<FlinkJobMapper, FlinkJob> {

    private final FlinkClusterService flinkClusterService;

    @Value("${rayflow.flink.rest-connect-timeout-ms:3000}")
    private int connectTimeoutMs;

    @Value("${rayflow.flink.rest-read-timeout-ms:10000}")
    private int readTimeoutMs;

    /**
     * 分页查询作业列表
     */
    public IPage<FlinkJob> pageJobs(Page<FlinkJob> page) {
        return this.page(page);
    }

    /**
     * 提交作业
     */
    public FlinkJob submitJob(FlinkJob job) {
        job.setStatus("CREATED");
        this.save(job);
        log.info("Job created: id={}, name={}", job.getId(), job.getJobName());
        // TODO: 调用 Flink REST API 提交作业
        return job;
    }

    /**
     * 取消作业
     */
    public void cancelJob(Long id) {
        FlinkJob job = this.getById(id);
        if (job == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        if (job.getFlinkJobId() == null || job.getFlinkJobId().isBlank()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink Job ID 为空，无法取消运行作业");
        }
        FlinkCluster cluster = flinkClusterService.getById(job.getClusterId());
        if (cluster == null) {
            throw new BusinessException(ResultCode.FLINK_CLUSTER_NOT_FOUND);
        }
        new FlinkRestClient(cluster.getAddress(), connectTimeoutMs, readTimeoutMs).cancelJob(job.getFlinkJobId());
        job.setStatus("CANCELED");
        this.updateById(job);
        log.info("Job canceled: id={}, flinkJobId={}", id, job.getFlinkJobId());
    }
}
