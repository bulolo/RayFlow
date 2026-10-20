package com.rayflow.server.controller;

import com.rayflow.common.result.R;
import com.rayflow.server.model.request.resource.FlinkUdfBuildRequest;
import com.rayflow.server.model.request.resource.FlinkUdfDraftRequest;
import com.rayflow.server.model.response.resource.FlinkUdfDraftResponse;
import com.rayflow.server.model.response.resource.FlinkUdfResourceResponse;
import com.rayflow.server.security.RequireWorkspacePermission;
import com.rayflow.server.service.FlinkUdfResourceService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@Tag(name = "Flink UDF Resource Management")
@RestController
@RequestMapping("/api/flink/udf-resources")
@RequiredArgsConstructor
@RequireWorkspacePermission("jar-resource")
public class FlinkUdfResourceController {

    private final FlinkUdfResourceService udfResourceService;

    @Operation(summary = "获取当前工作空间的 Flink UDF 列表", operationId = "listFlinkUdfResources")
    @GetMapping
    public R<List<FlinkUdfResourceResponse>> list() {
        return R.ok(udfResourceService.listCurrentTenantResources());
    }

    @Operation(summary = "获取当前工作空间的 UDF 草稿", operationId = "listFlinkUdfDrafts")
    @GetMapping("/drafts")
    public R<List<FlinkUdfDraftResponse>> listDrafts() {
        return R.ok(udfResourceService.listDrafts());
    }

    @Operation(summary = "保存 UDF 草稿", operationId = "saveFlinkUdfDraft")
    @PutMapping("/drafts")
    public R<FlinkUdfDraftResponse> saveDraft(@Valid @RequestBody FlinkUdfDraftRequest request) {
        return R.ok(udfResourceService.saveDraft(request));
    }

    @Operation(summary = "删除 UDF 草稿", operationId = "deleteFlinkUdfDraft")
    @DeleteMapping("/drafts/{id}")
    public R<Void> deleteDraft(@PathVariable Long id) {
        udfResourceService.deleteDraft(id);
        return R.ok();
    }

    @Operation(summary = "获取 Flink UDF 详情", operationId = "getFlinkUdfResource")
    @GetMapping("/{id}")
    public R<FlinkUdfResourceResponse> get(@PathVariable Long id) {
        return R.ok(udfResourceService.get(id));
    }

    @Operation(summary = "隔离编译 Java Flink UDF 并保存为版本资源", operationId = "buildFlinkUdfResource")
    @PostMapping
    public R<FlinkUdfResourceResponse> build(@Valid @RequestBody FlinkUdfBuildRequest request) {
        return R.ok(udfResourceService.build(request));
    }

    @Operation(summary = "删除 Flink UDF 及其未被引用的 JAR", operationId = "deleteFlinkUdfResource")
    @DeleteMapping("/{id}")
    public R<Void> delete(@PathVariable Long id) {
        udfResourceService.delete(id);
        return R.ok();
    }
}
