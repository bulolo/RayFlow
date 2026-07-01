package com.rayflow.server.controller;

import com.rayflow.common.result.R;
import com.rayflow.server.model.dto.PaimonCatalogDetailResponse;
import com.rayflow.server.model.dto.PaimonCatalogRequest;
import com.rayflow.server.model.entity.PaimonCatalog;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.service.PaimonCatalogService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.BeanUtils;
import org.springframework.web.bind.annotation.*;

/**
 * Paimon 管理
 */
@Tag(name = "Paimon Management")
@RestController
@RequestMapping("/api/paimon/catalogs")
@RequiredArgsConstructor
public class PaimonController {

    private final PaimonCatalogService paimonCatalogService;

    @Operation(summary = "获取 Catalog 列表", operationId = "listPaimonCatalogs")
    @GetMapping
    public R<PageResponse<PaimonCatalog>> list(
            @RequestParam(name = "is_pager", defaultValue = "0") int isPager,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "10") int size) {
        return R.ok(PageResponse.of(paimonCatalogService.listCurrentTenantCatalogs(), isPager, page, size));
    }

    @Operation(summary = "获取 Catalog 详情", operationId = "getPaimonCatalog")
    @GetMapping("/{id}")
    public R<PaimonCatalogDetailResponse> detail(@PathVariable Long id) {
        return R.ok(PaimonCatalogDetailResponse.from(paimonCatalogService.getRequired(id)));
    }

    @Operation(summary = "创建 Catalog", operationId = "createPaimonCatalog")
    @PostMapping
    public R<Void> create(@Valid @RequestBody PaimonCatalogRequest request) {
        paimonCatalogService.createCatalog(toEntity(request));
        return R.ok();
    }

    @Operation(summary = "更新 Catalog", operationId = "updatePaimonCatalog")
    @PutMapping("/{id}")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody PaimonCatalogRequest request) {
        paimonCatalogService.updateCatalog(id, toEntity(request));
        return R.ok();
    }

    @Operation(summary = "检查 Catalog 连通性", operationId = "checkPaimonCatalog")
    @PostMapping("/{id}:check")
    public R<Boolean> check(@PathVariable Long id) {
        return R.ok(paimonCatalogService.checkCatalog(id));
    }

    @Operation(summary = "删除 Catalog", operationId = "deletePaimonCatalog")
    @DeleteMapping("/{id}")
    public R<Void> delete(@PathVariable Long id) {
        paimonCatalogService.deleteCatalog(id);
        return R.ok();
    }

    private static PaimonCatalog toEntity(PaimonCatalogRequest request) {
        PaimonCatalog catalog = new PaimonCatalog();
        BeanUtils.copyProperties(request, catalog);
        return catalog;
    }
}
