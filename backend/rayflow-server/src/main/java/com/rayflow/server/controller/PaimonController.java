package com.rayflow.server.controller;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.rayflow.common.result.R;
import com.rayflow.server.model.request.resource.PaimonCatalogRequest;
import com.rayflow.server.model.response.resource.PaimonCatalogDetailResponse;
import com.rayflow.server.model.response.resource.PaimonCatalogResponse;
import com.rayflow.server.model.entity.PaimonCatalog;
import com.rayflow.server.model.vo.PageResponse;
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
    public R<PageResponse<PaimonCatalogResponse>> list(
            @RequestParam(name = "is_pager", defaultValue = "0") int isPager,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "10") int size) {
        if (isPager != 1) {
            return R.ok(PageResponse.of(paimonCatalogService.listCurrentTenantCatalogs(), PaimonCatalogResponse::from));
        }
        IPage<PaimonCatalog> catalogs = paimonCatalogService.pageCurrentTenantCatalogs(
                new Page<>(Math.max(page, 1), Math.max(size, 1))
        );
        return R.ok(PageResponse.from(catalogs, PaimonCatalogResponse::from));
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
        catalog.setCatalogName(request.getCatalogName());
        catalog.setWarehouse(request.getWarehouse());
        catalog.setMetastoreType(request.getMetastoreType());
        catalog.setOptions(request.getOptions());
        catalog.setStatus(request.getStatus());
        catalog.setDescription(request.getDescription());
        return catalog;
    }
}
