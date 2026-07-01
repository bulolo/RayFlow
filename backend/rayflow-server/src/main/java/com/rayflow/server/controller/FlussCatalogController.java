package com.rayflow.server.controller;

import com.rayflow.common.result.R;
import com.rayflow.server.model.dto.FlussCatalogRequest;
import com.rayflow.server.model.entity.FlussCatalog;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.service.FlussCatalogService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.BeanUtils;
import org.springframework.web.bind.annotation.*;

/**
 * Fluss Catalog 管理
 */
@Tag(name = "Fluss Catalog Management")
@RestController
@RequestMapping("/api/fluss/catalogs")
@RequiredArgsConstructor
public class FlussCatalogController {

    private final FlussCatalogService flussCatalogService;

    @Operation(summary = "获取 Catalog 列表", operationId = "listFlussCatalogs")
    @GetMapping
    public R<PageResponse<FlussCatalog>> list(
            @RequestParam(name = "is_pager", defaultValue = "0") int isPager,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "10") int size) {
        return R.ok(PageResponse.of(flussCatalogService.listCurrentTenantCatalogs(), isPager, page, size));
    }

    @Operation(summary = "获取 Catalog 详情", operationId = "getFlussCatalog")
    @GetMapping("/{id}")
    public R<FlussCatalog> detail(@PathVariable Long id) {
        return R.ok(flussCatalogService.getRequired(id));
    }

    @Operation(summary = "创建 Catalog", operationId = "createFlussCatalog")
    @PostMapping
    public R<Void> create(@Valid @RequestBody FlussCatalogRequest request) {
        flussCatalogService.createCatalog(toEntity(request));
        return R.ok();
    }

    @Operation(summary = "更新 Catalog", operationId = "updateFlussCatalog")
    @PutMapping("/{id}")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody FlussCatalogRequest request) {
        flussCatalogService.updateCatalog(id, toEntity(request));
        return R.ok();
    }

    @Operation(summary = "检查 Catalog 连通性", operationId = "checkFlussCatalog")
    @PostMapping("/{id}:check")
    public R<Boolean> check(@PathVariable Long id) {
        return R.ok(flussCatalogService.checkCatalog(id));
    }

    @Operation(summary = "删除 Catalog", operationId = "deleteFlussCatalog")
    @DeleteMapping("/{id}")
    public R<Void> delete(@PathVariable Long id) {
        flussCatalogService.getRequired(id);
        flussCatalogService.removeById(id);
        return R.ok();
    }

    private static FlussCatalog toEntity(FlussCatalogRequest request) {
        FlussCatalog catalog = new FlussCatalog();
        BeanUtils.copyProperties(request, catalog);
        return catalog;
    }
}
