package com.rayflow.server.controller;

import com.rayflow.server.security.RequireWorkspacePermission;

import com.rayflow.common.result.R;
import com.rayflow.server.model.request.flink.FlinkSqlPreviewRequest;
import com.rayflow.server.model.request.flink.FlinkSqlValidateRequest;
import com.rayflow.server.model.response.flink.FlinkSqlPreviewResponse;
import com.rayflow.server.model.response.flink.FlinkSqlValidateResponse;
import com.rayflow.server.service.FlinkSqlPreviewService;
import com.rayflow.server.service.FlinkSqlValidationService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Flink SQL 交互式调试与数据预览
 */
@Tag(name = "Flink SQL Debugging")
@RestController
@RequestMapping("/api/flink")
@RequiredArgsConstructor
@RequireWorkspacePermission("flink-job")
public class FlinkSqlPreviewController {

    private final FlinkSqlPreviewService previewService;
    private final FlinkSqlValidationService validationService;

    @Operation(summary = "提交 SQL 调试预览", operationId = "executeFlinkSqlPreview")
    @PostMapping("/sql:preview")
    @RequireWorkspacePermission("flink-job:run")
    public R<FlinkSqlPreviewResponse> preview(@Valid @RequestBody FlinkSqlPreviewRequest request) {
        return R.ok(previewService.executePreview(request));
    }

    @Operation(summary = "读取运行中的 SQL 调试结果", operationId = "getFlinkSqlPreview")
    @GetMapping("/sql-previews/{jobId}")
    @RequireWorkspacePermission("flink-job:run")
    public R<FlinkSqlPreviewResponse> getPreview(
            @PathVariable String jobId,
            @RequestParam Long clusterId) {
        return R.ok(previewService.getPreview(clusterId, jobId));
    }

    @Operation(summary = "停止 SQL 调试作业", operationId = "stopFlinkSqlPreview")
    @DeleteMapping("/sql-previews/{jobId}")
    @RequireWorkspacePermission("flink-job:run")
    public R<FlinkSqlPreviewResponse> stopPreview(
            @PathVariable String jobId,
            @RequestParam Long clusterId) {
        return R.ok(previewService.stopPreview(clusterId, jobId));
    }

    @Operation(summary = "校验 Flink SQL", operationId = "validateFlinkSql")
    @PostMapping("/sql:validate")
    @RequireWorkspacePermission("flink-job:run")
    public R<FlinkSqlValidateResponse> validate(@Valid @RequestBody FlinkSqlValidateRequest request) {
        return R.ok(validationService.validate(request));
    }
}
