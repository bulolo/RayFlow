package com.rayflow.server.controller;

import com.rayflow.common.result.R;
import com.rayflow.server.model.dto.PaimonCatalogRequest;
import com.rayflow.server.model.entity.PaimonCatalog;
import com.rayflow.server.service.PaimonCatalogService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.BeanUtils;
import org.springframework.web.bind.annotation.*;

import java.util.List;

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
    public R<List<PaimonCatalog>> list() {
        return R.ok(paimonCatalogService.list());
    }

    @Operation(summary = "获取 Catalog 详情", operationId = "getPaimonCatalog")
    @GetMapping("/{id}")
    public R<PaimonCatalog> detail(@PathVariable Long id) {
        return R.ok(paimonCatalogService.getById(id));
    }

    @Operation(summary = "创建 Catalog", operationId = "createPaimonCatalog")
    @PostMapping
    public R<Void> create(@Valid @RequestBody PaimonCatalogRequest request) {
        paimonCatalogService.save(toEntity(request));
        return R.ok();
    }

    @Operation(summary = "更新 Catalog", operationId = "updatePaimonCatalog")
    @PutMapping("/{id}")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody PaimonCatalogRequest request) {
        PaimonCatalog catalog = toEntity(request);
        catalog.setId(id);
        paimonCatalogService.updateById(catalog);
        return R.ok();
    }

    @Operation(summary = "删除 Catalog", operationId = "deletePaimonCatalog")
    @DeleteMapping("/{id}")
    public R<Void> delete(@PathVariable Long id) {
        paimonCatalogService.removeById(id);
        return R.ok();
    }

    private static PaimonCatalog toEntity(PaimonCatalogRequest request) {
        PaimonCatalog catalog = new PaimonCatalog();
        BeanUtils.copyProperties(request, catalog);
        return catalog;
    }
}
