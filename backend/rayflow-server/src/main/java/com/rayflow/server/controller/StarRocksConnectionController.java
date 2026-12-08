package com.rayflow.server.controller;

import com.rayflow.server.security.RequireWorkspacePermission;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.rayflow.common.result.R;
import com.rayflow.server.converter.ResourceConverter;
import com.rayflow.server.model.request.resource.StarRocksConnectionRequest;
import com.rayflow.server.model.request.resource.StarRocksDdlRequest;
import com.rayflow.server.model.request.resource.StarRocksSqlQueryRequest;
import com.rayflow.server.model.response.resource.StarRocksCatalogResponse;
import com.rayflow.server.model.response.resource.StarRocksConnectionResponse;
import com.rayflow.server.model.response.resource.StarRocksDatabaseResponse;
import com.rayflow.server.model.response.resource.StarRocksObjectDefinitionResponse;
import com.rayflow.server.model.response.resource.StarRocksObjectResponse;
import com.rayflow.server.model.response.resource.StarRocksObjectSchemaResponse;
import com.rayflow.server.model.response.resource.StarRocksPreviewResponse;
import com.rayflow.server.model.entity.StarRocksConnection;
import com.rayflow.server.model.vo.PageRequestParams;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.service.StarRocksBrowserService;
import com.rayflow.server.service.StarRocksConnectionService;
import com.rayflow.server.service.StarRocksSqlAccessPolicy;
import com.rayflow.server.service.WorkspacePermissionService;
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
 * StarRocks connection management.
 */
@Tag(name = "StarRocks Connection Management")
@RestController
@RequestMapping("/api/starrocks/connections")
@RequiredArgsConstructor
@RequireWorkspacePermission("starrocks")
public class StarRocksConnectionController {

    private final StarRocksConnectionService starRocksConnectionService;
    private final StarRocksBrowserService starRocksBrowserService;
    private final WorkspacePermissionService workspacePermissionService;

    @Operation(summary = "获取 StarRocks 连接列表", operationId = "listStarRocksConnections")
    @GetMapping
    public R<PageResponse<StarRocksConnectionResponse>> list(
            @RequestParam(name = "isPager", defaultValue = "0") int isPager,
            @RequestParam(name = "page", defaultValue = "1") int page,
            @RequestParam(name = "size", defaultValue = "10") int size) {
        PageRequestParams pagination = PageRequestParams.of(isPager, page, size);
        if (!pagination.isPaged()) {
            return R.ok(PageResponse.fromList(starRocksConnectionService.listCurrentTenantConnections(), StarRocksConnectionResponse::from));
        }
        IPage<StarRocksConnection> connections = starRocksConnectionService.pageCurrentTenantConnections(
                pagination.toPage()
        );
        return R.ok(PageResponse.fromPage(connections, StarRocksConnectionResponse::from));
    }

    @Operation(summary = "获取 StarRocks 连接详情", operationId = "getStarRocksConnection")
    @GetMapping("/{id}")
    public R<StarRocksConnectionResponse> detail(@PathVariable Long id) {
        return R.ok(StarRocksConnectionResponse.from(starRocksConnectionService.getRequired(id)));
    }

    @Operation(summary = "创建 StarRocks 连接", operationId = "createStarRocksConnection")
    @PostMapping
    public R<Void> create(@Valid @RequestBody StarRocksConnectionRequest request) {
        starRocksConnectionService.createConnection(ResourceConverter.toEntity(request));
        return R.ok();
    }

    @Operation(summary = "更新 StarRocks 连接", operationId = "updateStarRocksConnection")
    @PutMapping("/{id}")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody StarRocksConnectionRequest request) {
        starRocksConnectionService.updateConnection(id, ResourceConverter.toEntity(request));
        return R.ok();
    }

    @Operation(summary = "检查 StarRocks 连接", operationId = "checkStarRocksConnection")
    @PostMapping("/{id}:check")
    public R<Boolean> check(@PathVariable Long id) {
        return R.ok(starRocksConnectionService.checkConnection(id));
    }

    @Operation(summary = "浏览 StarRocks Catalog 列表", operationId = "listStarRocksCatalogs")
    @GetMapping("/{id}/catalogs")
    public R<List<StarRocksCatalogResponse>> listCatalogs(
            @PathVariable Long id,
            @RequestParam(name = "refresh", defaultValue = "false") boolean refresh) {
        return R.ok(starRocksBrowserService.listCatalogs(id, refresh));
    }

    @Operation(summary = "浏览 StarRocks Database 列表", operationId = "listStarRocksDatabases")
    @GetMapping("/{id}/databases")
    public R<List<StarRocksDatabaseResponse>> listDatabases(
            @PathVariable Long id,
            @RequestParam(name = "catalogName", defaultValue = "default_catalog") String catalogName,
            @RequestParam(name = "refresh", defaultValue = "false") boolean refresh) {
        return R.ok(starRocksBrowserService.listDatabases(id, catalogName, refresh));
    }

    @Operation(summary = "浏览 StarRocks 对象列表", operationId = "listStarRocksObjects")
    @GetMapping("/{id}/databases/{databaseName}/objects")
    @RequireWorkspacePermission("starrocks:read")
    public R<List<StarRocksObjectResponse>> listObjects(
            @PathVariable Long id,
            @PathVariable String databaseName,
            @RequestParam(name = "catalogName", defaultValue = "default_catalog") String catalogName,
            @RequestParam(name = "refresh", defaultValue = "false") boolean refresh) {
        return R.ok(starRocksBrowserService.listObjects(id, catalogName, databaseName, refresh));
    }

    @Operation(summary = "浏览 StarRocks 对象 Schema", operationId = "getStarRocksObjectSchema")
    @GetMapping("/{id}/databases/{databaseName}/objects/{objectName}/schema")
    @RequireWorkspacePermission("starrocks:read")
    public R<StarRocksObjectSchemaResponse> getObjectSchema(
            @PathVariable Long id,
            @PathVariable String databaseName,
            @PathVariable String objectName,
            @RequestParam(name = "catalogName", defaultValue = "default_catalog") String catalogName,
            @RequestParam(name = "refresh", defaultValue = "false") boolean refresh) {
        return R.ok(starRocksBrowserService.getSchema(id, catalogName, databaseName, objectName, refresh));
    }

    @Operation(summary = "浏览 StarRocks 对象定义", operationId = "getStarRocksObjectDefinition")
    @GetMapping("/{id}/databases/{databaseName}/objects/{objectName}/definition")
    @RequireWorkspacePermission("starrocks:read")
    public R<StarRocksObjectDefinitionResponse> getObjectDefinition(
            @PathVariable Long id,
            @PathVariable String databaseName,
            @PathVariable String objectName,
            @RequestParam(name = "catalogName", defaultValue = "default_catalog") String catalogName,
            @RequestParam(name = "refresh", defaultValue = "false") boolean refresh) {
        return R.ok(starRocksBrowserService.getDefinition(id, catalogName, databaseName, objectName, refresh));
    }

    @Operation(summary = "浏览 StarRocks 对象分区", operationId = "listStarRocksObjectPartitions")
    @GetMapping("/{id}/databases/{databaseName}/objects/{objectName}/partitions")
    @RequireWorkspacePermission("starrocks:read")
    public R<StarRocksPreviewResponse> listObjectPartitions(
            @PathVariable Long id,
            @PathVariable String databaseName,
            @PathVariable String objectName,
            @RequestParam(name = "catalogName", defaultValue = "default_catalog") String catalogName,
            @RequestParam(name = "refresh", defaultValue = "false") boolean refresh) {
        return R.ok(starRocksBrowserService.listPartitions(id, catalogName, databaseName, objectName, refresh));
    }

    @Operation(summary = "预览 StarRocks 对象数据", operationId = "previewStarRocksObject")
    @GetMapping("/{id}/databases/{databaseName}/objects/{objectName}/preview")
    @RequireWorkspacePermission("starrocks:query")
    public R<StarRocksPreviewResponse> previewObject(
            @PathVariable Long id,
            @PathVariable String databaseName,
            @PathVariable String objectName,
            @RequestParam(name = "catalogName", defaultValue = "default_catalog") String catalogName,
            @RequestParam(name = "limit", defaultValue = "100") Integer limit) {
        return R.ok(starRocksBrowserService.preview(id, catalogName, databaseName, objectName, limit));
    }

    @Operation(summary = "执行 StarRocks 建表或物化视图 DDL", operationId = "executeStarRocksDdl")
    @PostMapping("/{id}:execute-ddl")
    public R<Void> executeDdl(@PathVariable Long id, @Valid @RequestBody StarRocksDdlRequest request) {
        starRocksBrowserService.executeDdl(id, request);
        return R.ok();
    }

    @Operation(summary = "执行 StarRocks SQL 命令", operationId = "executeStarRocksQuery")
    @PostMapping("/{id}:query")
    @RequireWorkspacePermission("starrocks:read")
    public R<StarRocksPreviewResponse> executeQuery(@PathVariable Long id, @Valid @RequestBody StarRocksSqlQueryRequest request) {
        workspacePermissionService.requirePermission(StarRocksSqlAccessPolicy.requiredPermission(request.getSql()));
        return R.ok(starRocksBrowserService.executeQuery(id, request));
    }

    @Operation(summary = "删除 StarRocks 连接", operationId = "deleteStarRocksConnection")
    @DeleteMapping("/{id}")
    public R<Void> delete(@PathVariable Long id) {
        starRocksConnectionService.deleteConnection(id);
        return R.ok();
    }

}
