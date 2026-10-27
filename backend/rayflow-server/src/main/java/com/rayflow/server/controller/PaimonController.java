package com.rayflow.server.controller;

import com.rayflow.server.security.RequireWorkspacePermission;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.rayflow.common.result.R;
import com.rayflow.server.converter.ResourceConverter;
import com.rayflow.server.model.request.resource.PaimonCatalogRequest;
import com.rayflow.server.model.request.resource.PaimonSqlQueryRequest;
import com.rayflow.server.model.response.resource.PaimonCatalogDetailResponse;
import com.rayflow.server.model.response.resource.PaimonCatalogResponse;
import com.rayflow.server.model.response.resource.PaimonDatabaseResponse;
import com.rayflow.server.model.response.resource.PaimonTableDefinitionResponse;
import com.rayflow.server.model.response.resource.PaimonTableFileContentResponse;
import com.rayflow.server.model.response.resource.PaimonTableFilesResponse;
import com.rayflow.server.model.response.resource.PaimonTablePreviewResponse;
import com.rayflow.server.model.response.resource.PaimonTableResponse;
import com.rayflow.server.model.response.resource.PaimonTableSchemaResponse;
import com.rayflow.server.model.response.resource.PaimonTableSnapshotsResponse;
import com.rayflow.server.model.response.resource.PaimonSnapshotLineageResponse;
import com.rayflow.server.model.entity.PaimonCatalog;
import com.rayflow.server.model.vo.PageRequestParams;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.service.PaimonCatalogBrowserService;
import com.rayflow.server.service.PaimonCatalogService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * Paimon 管理
 */
@Tag(name = "Paimon Management")
@RestController
@RequestMapping("/api/paimon/catalogs")
@RequiredArgsConstructor
@RequireWorkspacePermission("paimon")
public class PaimonController {

    private final PaimonCatalogService paimonCatalogService;
    private final PaimonCatalogBrowserService paimonCatalogBrowserService;

    @Operation(summary = "获取 Catalog 列表", operationId = "listPaimonCatalogs")
    @GetMapping
    public R<PageResponse<PaimonCatalogResponse>> list(
            @RequestParam(name = "isPager", defaultValue = "0") int isPager,
            @RequestParam(name = "page", defaultValue = "1") int page,
            @RequestParam(name = "size", defaultValue = "10") int size) {
        PageRequestParams pagination = PageRequestParams.of(isPager, page, size);
        if (!pagination.isPaged()) {
            return R.ok(PageResponse.fromList(paimonCatalogService.listCurrentTenantCatalogs(), PaimonCatalogResponse::from));
        }
        IPage<PaimonCatalog> catalogs = paimonCatalogService.pageCurrentTenantCatalogs(
                pagination.toPage()
        );
        return R.ok(PageResponse.fromPage(catalogs, PaimonCatalogResponse::from));
    }

    @Operation(summary = "获取 Catalog 详情", operationId = "getPaimonCatalog")
    @GetMapping("/{id}")
    public R<PaimonCatalogDetailResponse> detail(@PathVariable Long id) {
        return R.ok(PaimonCatalogDetailResponse.from(paimonCatalogService.getRequiredForEdit(id)));
    }

    @Operation(summary = "创建 Catalog", operationId = "createPaimonCatalog")
    @PostMapping
    public R<Void> create(@Valid @RequestBody PaimonCatalogRequest request) {
        paimonCatalogService.createCatalog(ResourceConverter.toEntity(request));
        return R.ok();
    }

    @Operation(summary = "更新 Catalog", operationId = "updatePaimonCatalog")
    @PutMapping("/{id}")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody PaimonCatalogRequest request) {
        paimonCatalogService.updateCatalog(id, ResourceConverter.toEntity(request));
        return R.ok();
    }

    @Operation(summary = "检查 Catalog 连通性", operationId = "checkPaimonCatalog")
    @PostMapping("/{id}:check")
    @RequireWorkspacePermission("paimon:test")
    public R<Boolean> check(@PathVariable Long id) {
        return R.ok(paimonCatalogService.checkCatalog(id));
    }

    @Operation(summary = "浏览 Paimon Database 列表", operationId = "listPaimonDatabases")
    @GetMapping("/{id}/databases")
    public R<List<PaimonDatabaseResponse>> listDatabases(
            @PathVariable Long id,
            @RequestParam(name = "refresh", defaultValue = "false") boolean refresh) {
        return R.ok(paimonCatalogBrowserService.listDatabases(id, refresh));
    }

    @Operation(summary = "浏览 Paimon Table 列表", operationId = "listPaimonTables")
    @GetMapping("/{id}/databases/{databaseName}/tables")
    public R<List<PaimonTableResponse>> listTables(
            @PathVariable Long id,
            @PathVariable String databaseName,
            @RequestParam(name = "refresh", defaultValue = "false") boolean refresh) {
        return R.ok(paimonCatalogBrowserService.listTables(id, databaseName, refresh));
    }

    @Operation(summary = "删除空 Paimon Database", operationId = "deletePaimonDatabase")
    @DeleteMapping("/{id}/databases/{databaseName}")
    @RequireWorkspacePermission("paimon:delete-data")
    public R<Void> deleteDatabase(
            @PathVariable Long id,
            @PathVariable String databaseName) {
        paimonCatalogBrowserService.deleteDatabase(id, databaseName);
        return R.ok();
    }

    @Operation(summary = "删除 Paimon Table", operationId = "deletePaimonTable")
    @DeleteMapping("/{id}/databases/{databaseName}/tables/{tableName}")
    @RequireWorkspacePermission("paimon:delete-data")
    public R<Void> deleteTable(
            @PathVariable Long id,
            @PathVariable String databaseName,
            @PathVariable String tableName) {
        paimonCatalogBrowserService.deleteTable(id, databaseName, tableName);
        return R.ok();
    }

    @Operation(summary = "浏览 Paimon Table Schema", operationId = "getPaimonTableSchema")
    @GetMapping("/{id}/databases/{databaseName}/tables/{tableName}/schema")
    public R<PaimonTableSchemaResponse> getTableSchema(
            @PathVariable Long id,
            @PathVariable String databaseName,
            @PathVariable String tableName,
            @RequestParam(name = "refresh", defaultValue = "false") boolean refresh) {
        return R.ok(paimonCatalogBrowserService.getTableSchema(id, databaseName, tableName, refresh));
    }

    @Operation(summary = "浏览 Paimon Table 定义", operationId = "getPaimonTableDefinition")
    @GetMapping("/{id}/databases/{databaseName}/tables/{tableName}/definition")
    public R<PaimonTableDefinitionResponse> getTableDefinition(
            @PathVariable Long id,
            @PathVariable String databaseName,
            @PathVariable String tableName,
            @RequestParam(name = "refresh", defaultValue = "false") boolean refresh) {
        return R.ok(paimonCatalogBrowserService.getTableDefinition(id, databaseName, tableName, refresh));
    }

    @Operation(summary = "浏览 Paimon Table 文件目录", operationId = "listPaimonTableFiles")
    @GetMapping("/{id}/databases/{databaseName}/tables/{tableName}/files")
    public R<PaimonTableFilesResponse> listTableFiles(
            @PathVariable Long id,
            @PathVariable String databaseName,
            @PathVariable String tableName,
            @RequestParam(name = "path", required = false) String path,
            @RequestParam(name = "page", defaultValue = "1") int page,
            @RequestParam(name = "size", defaultValue = "200") int size,
            @RequestParam(name = "refresh", defaultValue = "false") boolean refresh) {
        return R.ok(paimonCatalogBrowserService.listTableFiles(id, databaseName, tableName, path, page, size, refresh));
    }

    @Operation(summary = "预览 Paimon Table 文件内容", operationId = "getPaimonTableFileContent")
    @GetMapping("/{id}/databases/{databaseName}/tables/{tableName}/files/content")
    public R<PaimonTableFileContentResponse> getTableFileContent(
            @PathVariable Long id,
            @PathVariable String databaseName,
            @PathVariable String tableName,
            @RequestParam String path) {
        return R.ok(paimonCatalogBrowserService.getTableFileContent(id, databaseName, tableName, path));
    }

    @Operation(summary = "浏览 Paimon Table Snapshot 列表", operationId = "listPaimonTableSnapshots")
    @GetMapping("/{id}/databases/{databaseName}/tables/{tableName}/snapshots")
    public R<PaimonTableSnapshotsResponse> listTableSnapshots(
            @PathVariable Long id,
            @PathVariable String databaseName,
            @PathVariable String tableName) {
        return R.ok(paimonCatalogBrowserService.listTableSnapshots(id, databaseName, tableName));
    }

    @Operation(summary = "浏览 Paimon Snapshot 清单文件链路", operationId = "getPaimonSnapshotLineage")
    @GetMapping("/{id}/databases/{databaseName}/tables/{tableName}/snapshots/{snapshotId}/lineage")
    public R<PaimonSnapshotLineageResponse> getSnapshotLineage(
            @PathVariable Long id,
            @PathVariable String databaseName,
            @PathVariable String tableName,
            @PathVariable Long snapshotId) {
        return R.ok(paimonCatalogBrowserService.getSnapshotLineage(id, databaseName, tableName, snapshotId));
    }

    @Operation(summary = "预览 Paimon Table 数据", operationId = "previewPaimonTable")
    @GetMapping("/{id}/databases/{databaseName}/tables/{tableName}/preview")
    @RequireWorkspacePermission("paimon:query")
    public R<PaimonTablePreviewResponse> previewTable(
            @PathVariable Long id,
            @PathVariable String databaseName,
            @PathVariable String tableName,
            @RequestParam(name = "limit", defaultValue = "100") Integer limit) {
        return R.ok(paimonCatalogBrowserService.previewTable(id, databaseName, tableName, limit));
    }

    @Operation(summary = "通过 Flink SQL 查询 Paimon Table", operationId = "queryPaimonTableSql")
    @PostMapping("/{id}/databases/{databaseName}/tables/{tableName}/query")
    @RequireWorkspacePermission("paimon:query")
    public R<PaimonTablePreviewResponse> queryTableSql(
            @PathVariable Long id,
            @PathVariable String databaseName,
            @PathVariable String tableName,
            @Valid @RequestBody PaimonSqlQueryRequest request) {
        return R.ok(paimonCatalogBrowserService.queryTable(
                id, databaseName, tableName, request.getSql(), request.getLimit()));
    }

    @Operation(summary = "删除 Catalog", operationId = "deletePaimonCatalog")
    @DeleteMapping("/{id}")
    public R<Void> delete(@PathVariable Long id) {
        paimonCatalogService.deleteCatalog(id);
        return R.ok();
    }

}
