package com.rayflow.server.controller;

import com.rayflow.server.security.RequireWorkspacePermission;

import com.rayflow.common.result.R;
import com.rayflow.server.model.request.job.JobComparisonSourceRequest;
import com.rayflow.server.model.request.job.JobSourceNamesRequest;
import com.rayflow.server.model.response.job.JobComparisonResponse;
import com.rayflow.server.model.response.job.JobComparisonSourceResponse;
import com.rayflow.server.model.response.job.JobExportDocument;
import com.rayflow.server.model.response.job.JobImportResponse;
import com.rayflow.server.service.JobComparisonSourceService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/flink/job-comparison-source")
@RequiredArgsConstructor
// Keep the published SDK module name independent of this internal Java class name.
@Tag(name = "flink-job-comparison-source-controller")
@RequireWorkspacePermission("flink-job")
public class JobComparisonSourceController {

    private final JobComparisonSourceService service;

    @Operation(summary = "获取作业差异对比来源", operationId = "getFlinkJobComparisonSource")
    @GetMapping
    public R<JobComparisonSourceResponse> get() {
        return R.ok(service.get());
    }

    @Operation(summary = "保存作业差异对比来源", operationId = "saveFlinkJobComparisonSource")
    @PutMapping
    public R<JobComparisonSourceResponse> save(@Valid @RequestBody JobComparisonSourceRequest request) {
        return R.ok(service.save(request));
    }

    @Operation(summary = "清空作业差异对比来源", operationId = "deleteFlinkJobComparisonSource")
    @DeleteMapping
    public R<Void> delete() {
        service.clear();
        return R.ok();
    }

    @Operation(summary = "测试作业差异对比来源", operationId = "testFlinkJobComparisonSource")
    @RequireWorkspacePermission("flink-job:transfer")
    @PostMapping("/connection:test")
    public R<JobExportDocument> test() {
        return R.ok(service.test());
    }

    @Operation(summary = "实时对比已配置来源", operationId = "compareConfiguredFlinkJobSource")
    @RequireWorkspacePermission("flink-job:read")
    @GetMapping("/comparison")
    public R<JobComparisonResponse> compare() {
        return R.ok(service.compare());
    }

    @Operation(summary = "同步来源 RayFlow 作业", operationId = "importFlinkJobSource")
    @RequireWorkspacePermission("flink-job:transfer")
    @PostMapping("/jobs:import")
    public R<JobImportResponse> importJobs(@Valid @RequestBody JobSourceNamesRequest request) {
        return R.ok(service.importJobs(request));
    }
}
