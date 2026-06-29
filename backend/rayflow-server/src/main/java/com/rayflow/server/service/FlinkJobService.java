package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.server.mapper.FlinkJobMapper;
import com.rayflow.server.model.entity.FlinkJob;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

/**
 * Flink 作业服务
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class FlinkJobService extends ServiceImpl<FlinkJobMapper, FlinkJob> {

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
        if (job != null) {
            job.setStatus("CANCELED");
            this.updateById(job);
            log.info("Job canceled: id={}", id);
            // TODO: 调用 Flink REST API 取消作业
        }
    }
}
