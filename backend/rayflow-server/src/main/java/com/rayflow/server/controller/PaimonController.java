package com.rayflow.server.controller;

import com.rayflow.common.result.R;
import com.rayflow.server.model.entity.PaimonCatalog;
import com.rayflow.server.service.PaimonCatalogService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/**
 * Paimon 管理
 */
@Tag(name = "Paimon 管理")
@RestController
@RequestMapping("/api/paimon/catalogs")
@RequiredArgsConstructor
public class PaimonController {

    private final PaimonCatalogService paimonCatalogService;

    @Operation(summary = "获取 Catalog 列表")
    @GetMapping
    public R<List<PaimonCatalog>> list() {
        return R.ok(paimonCatalogService.list());
    }

    @Operation(summary = "获取 Catalog 详情")
    @GetMapping("/{id}")
    public R<PaimonCatalog> detail(@PathVariable Long id) {
        return R.ok(paimonCatalogService.getById(id));
    }

    @Operation(summary = "创建 Catalog")
    @PostMapping
    public R<Void> create(@RequestBody PaimonCatalog catalog) {
        paimonCatalogService.save(catalog);
        return R.ok();
    }

    @Operation(summary = "更新 Catalog")
    @PutMapping("/{id}")
    public R<Void> update(@PathVariable Long id, @RequestBody PaimonCatalog catalog) {
        catalog.setId(id);
        paimonCatalogService.updateById(catalog);
        return R.ok();
    }

    @Operation(summary = "删除 Catalog")
    @DeleteMapping("/{id}")
    public R<Void> delete(@PathVariable Long id) {
        paimonCatalogService.removeById(id);
        return R.ok();
    }
}
