package com.rayflow.server.controller;

import com.rayflow.common.result.R;
import com.rayflow.server.model.request.resource.DataSourceConnectionRequest;
import com.rayflow.server.model.response.resource.DataSourceConnectionResponse;
import com.rayflow.server.model.response.resource.DataSourceInspection.*;
import com.rayflow.server.security.RequireWorkspacePermission;
import com.rayflow.server.service.DataSourceConnectionService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/data-sources")
@RequireWorkspacePermission("data-source")
@RequiredArgsConstructor
@Tag(name = "Data Source Management")
public class DataSourceConnectionController {

    private final DataSourceConnectionService service;

    @GetMapping
    @RequireWorkspacePermission(value = "data-source", resourceWorkspace = true)
    @Operation(summary = "列出工作空间数据源", operationId = "listDataSources")
    public R<List<DataSourceConnectionResponse>> list() {
        return R.ok(service.listVisible());
    }

    @PostMapping
    @Operation(summary = "创建数据源", operationId = "createDataSource")
    public R<Void> create(@Valid @RequestBody DataSourceConnectionRequest request) {
        service.create(request);
        return R.ok();
    }

    @PutMapping("/{id}")
    @Operation(summary = "更新数据源", operationId = "updateDataSource")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody DataSourceConnectionRequest request) {
        service.update(id, request);
        return R.ok();
    }

    @DeleteMapping("/{id}")
    @Operation(summary = "删除数据源", operationId = "deleteDataSource")
    public R<Void> delete(@PathVariable Long id) {
        service.delete(id);
        return R.ok();
    }

    @PostMapping("/{id}:check")
    @RequireWorkspacePermission("data-source:test")
    @Operation(summary = "检测已保存的数据源", operationId = "checkDataSource")
    public R<Check> check(@PathVariable Long id) {
        return R.ok(service.checkSaved(id));
    }

    @PostMapping("/draft:check")
    @RequireWorkspacePermission(value = "data-source", resourceWorkspace = true)
    @Operation(summary = "检测未保存的数据源配置", operationId = "checkDataSourceDraft")
    public R<Check> checkDraft(@Valid @RequestBody DataSourceConnectionRequest request,
                               @RequestParam(required = false) Long id) {
        return R.ok(service.checkDraft(request, id));
    }

    @GetMapping("/{id}/namespaces")
    @Operation(summary = "浏览数据源目录、库和 Schema", operationId = "listDataSourceNamespaces")
    public R<List<Namespace>> namespaces(@PathVariable Long id) {
        return R.ok(service.namespaces(id));
    }

    @GetMapping("/{id}/objects")
    @Operation(summary = "浏览数据源库表与集合", operationId = "listDataSourceObjects")
    public R<List<ObjectName>> objects(@PathVariable Long id, @RequestParam String catalog,
                                      @RequestParam(required = false) String schema) {
        return R.ok(service.objects(id, catalog, schema));
    }

    @GetMapping("/{id}/object-details")
    @Operation(summary = "浏览表字段或集合索引", operationId = "getDataSourceObjectDetails")
    public R<ObjectDetails> details(@PathVariable Long id, @RequestParam String catalog,
                                    @RequestParam(required = false) String schema, @RequestParam String object) {
        return R.ok(service.details(id, catalog, schema, object));
    }

    @GetMapping("/{id}/object-preview")
    @RequireWorkspacePermission("data-source:query")
    @Operation(summary = "预览表数据或集合文档", operationId = "previewDataSourceObject")
    public R<ObjectPreview> preview(@PathVariable Long id, @RequestParam String catalog,
                                    @RequestParam(required = false) String schema, @RequestParam String object) {
        return R.ok(service.preview(id, catalog, schema, object));
    }

    @GetMapping("/{id}/object-definition")
    @Operation(summary = "读取数据库对象定义", operationId = "getDataSourceObjectDefinition")
    public R<ObjectDefinition> definition(@PathVariable Long id, @RequestParam String catalog,
                                          @RequestParam(required = false) String schema, @RequestParam String object) {
        return R.ok(service.definition(id, catalog, schema, object));
    }
}
