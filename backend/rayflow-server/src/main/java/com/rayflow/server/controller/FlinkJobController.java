package com.rayflow.server.controller;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.rayflow.common.result.R;
import com.rayflow.server.model.dto.FlinkJobRequest;
import com.rayflow.server.model.dto.SavepointRequest;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.service.FlinkSavepointService;
import com.rayflow.server.service.FlinkJobService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.BeanUtils;
import org.springframework.web.bind.annotation.*;

/**
 * Flink 作业管理
 */
@Tag(name = "Flink Job Management")
@RestController
@RequestMapping("/api/flink")
@RequiredArgsConstructor
public class FlinkJobController {

    private final FlinkJobService flinkJobService;
    private final FlinkSavepointService flinkSavepointService;

    @Operation(summary = "分页查询作业列表", operationId = "listFlinkJobs")
    @GetMapping("/jobs")
    public R<PageResponse<FlinkJob>> list(
            @RequestParam(name = "is_pager", defaultValue = "1") int isPager,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String status,
            @RequestParam(name = "job_type", required = false) String jobType) {
        Page<FlinkJob> pageRequest = new Page<>(page, isPager == 1 ? size : Long.MAX_VALUE);
        IPage<FlinkJob> result = flinkJobService.pageJobs(pageRequest, keyword, status, jobType);
        return R.ok(PageResponse.from(result, isPager));
    }

    @Operation(summary = "获取作业详情", operationId = "getFlinkJob")
    @GetMapping("/jobs/{id}")
    public R<FlinkJob> detail(@PathVariable Long id) {
        return R.ok(flinkJobService.getRequired(id));
    }

    @Operation(summary = "创建作业", operationId = "submitFlinkJob")
    @PostMapping("/jobs")
    public R<FlinkJob> submit(@Valid @RequestBody FlinkJobRequest request) {
        return R.ok(flinkJobService.createJob(toEntity(request)));
    }

    @Operation(summary = "创建并启动作业", operationId = "submitAndStartFlinkJob")
    @PostMapping("/jobs:submit")
    public R<FlinkJob> submitAndStart(@Valid @RequestBody FlinkJobRequest request) {
        return R.ok(flinkJobService.submitJob(toEntity(request)));
    }

    @Operation(summary = "启动作业", operationId = "startFlinkJob")
    @PostMapping("/jobs/{id}:start")
    public R<FlinkJob> start(@PathVariable Long id) {
        return R.ok(flinkJobService.startJob(id));
    }

    @Operation(summary = "更新作业", operationId = "updateFlinkJob")
    @PutMapping("/jobs/{id}")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody FlinkJobRequest request) {
        FlinkJob existing = flinkJobService.getRequired(id);
        FlinkJob job = toEntity(request);
        job.setId(existing.getId());
        job.setTenantId(existing.getTenantId());
        job.setCreatedBy(existing.getCreatedBy());
        job.setFlinkJobId(existing.getFlinkJobId());
        job.setStatus(existing.getStatus());
        flinkJobService.updateById(job);
        return R.ok();
    }

    @Operation(summary = "取消作业", operationId = "cancelFlinkJob")
    @PostMapping("/jobs/{id}:cancel")
    public R<Void> cancel(@PathVariable Long id) {
        flinkJobService.cancelJob(id);
        return R.ok();
    }

    @Operation(summary = "触发 Savepoint", operationId = "triggerFlinkSavepoint")
    @PostMapping("/jobs/{id}:triggerSavepoint")
    public R<Object> triggerSavepoint(@PathVariable Long id, @RequestBody SavepointRequest request) {
        return R.ok(flinkSavepointService.trigger(
                id,
                request.getTargetDirectory(),
                Boolean.TRUE.equals(request.getCancelJob())
        ));
    }

    @Operation(summary = "删除作业", operationId = "deleteFlinkJob")
    @DeleteMapping("/jobs/{id}")
    public R<Void> delete(@PathVariable Long id) {
        flinkJobService.getRequired(id);
        flinkJobService.removeById(id);
        return R.ok();
    }

    private static FlinkJob toEntity(FlinkJobRequest request) {
        FlinkJob job = new FlinkJob();
        BeanUtils.copyProperties(request, job);
        return job;
    }
}
