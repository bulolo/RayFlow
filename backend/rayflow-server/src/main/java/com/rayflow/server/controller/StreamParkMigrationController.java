package com.rayflow.server.controller;

import com.rayflow.server.security.RequireWorkspacePermission;

import com.rayflow.common.result.R;
import com.rayflow.server.model.request.flink.StreamParkMigrationRequest;
import com.rayflow.server.model.request.flink.StreamParkMigrationSourceRequest;
import com.rayflow.server.model.response.flink.StreamParkMigrationResultResponse;
import com.rayflow.server.model.response.flink.StreamParkMigrationSourceResponse;
import com.rayflow.server.model.response.flink.StreamParkSourceJobResponse;
import com.rayflow.server.service.StreamParkFlinkJobMigrationService;
import com.rayflow.server.service.StreamParkMigrationSourceService;
import io.swagger.v3.oas.annotations.Operation;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/plugins/streampark-migration")
@RequiredArgsConstructor
@RequireWorkspacePermission("plugin")
public class StreamParkMigrationController {
    private final StreamParkMigrationSourceService sourceService;
    private final StreamParkFlinkJobMigrationService migrationService;

    @Operation(summary = "获取 StreamPark 迁移来源", operationId = "getStreamParkMigrationSource")
    @GetMapping("/source")
    @RequireWorkspacePermission("plugin:read")
    public R<StreamParkMigrationSourceResponse> getSource() { return R.ok(sourceService.get()); }

    @Operation(summary = "保存 StreamPark 迁移来源", operationId = "saveStreamParkMigrationSource")
    @PutMapping("/source")
    @RequireWorkspacePermission("plugin:manage")
    public R<StreamParkMigrationSourceResponse> saveSource(@Valid @RequestBody StreamParkMigrationSourceRequest request) {
        return R.ok(sourceService.save(request));
    }

    @Operation(summary = "清空 StreamPark 迁移来源", operationId = "deleteStreamParkMigrationSource")
    @DeleteMapping("/source")
    @RequireWorkspacePermission("plugin:manage")
    public R<Void> deleteSource() { sourceService.clear(); return R.ok(); }

    @Operation(summary = "测试 StreamPark 数据库连接", operationId = "testStreamParkMigrationSource")
    @PostMapping("/source:test")
    @RequireWorkspacePermission("plugin:manage")
    public R<Integer> testSource() { return R.ok(sourceService.test()); }

    @Operation(summary = "获取 StreamPark 来源作业", operationId = "listStreamParkSourceJobs")
    @GetMapping("/jobs")
    @RequireWorkspacePermission("plugin:read")
    public R<List<StreamParkSourceJobResponse>> listJobs() { return R.ok(sourceService.listJobs()); }

    @Operation(summary = "迁移选中的 StreamPark 作业", operationId = "migrateStreamParkJobs")
    @PostMapping("/jobs:migrate")
    @RequireWorkspacePermission("plugin:migrate")
    public R<StreamParkMigrationResultResponse> migrate(@Valid @RequestBody StreamParkMigrationRequest request) {
        return R.ok(migrationService.migrate(request));
    }

    @Operation(summary = "预览 StreamPark 作业迁移", operationId = "previewStreamParkMigration")
    @PostMapping("/jobs:preview-migration")
    @RequireWorkspacePermission("plugin:migrate")
    public R<StreamParkMigrationResultResponse> preview(@Valid @RequestBody StreamParkMigrationRequest request) {
        return R.ok(migrationService.preview(request));
    }
}
