package com.rayflow.server.controller;

import com.rayflow.common.result.R;
import com.rayflow.server.model.dto.FlussClusterRequest;
import com.rayflow.server.model.entity.FlussCluster;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.service.FlussClusterService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.BeanUtils;
import org.springframework.web.bind.annotation.*;

/**
 * Fluss 集群管理
 */
@Tag(name = "Fluss Cluster Management")
@RestController
@RequestMapping("/api/fluss/clusters")
@RequiredArgsConstructor
public class FlussClusterController {

    private final FlussClusterService flussClusterService;

    @Operation(summary = "获取 Fluss 集群列表", operationId = "listFlussClusters")
    @GetMapping
    public R<PageResponse<FlussCluster>> list(
            @RequestParam(name = "is_pager", defaultValue = "0") int isPager,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "10") int size) {
        return R.ok(PageResponse.of(flussClusterService.listCurrentTenantClusters(), isPager, page, size));
    }

    @Operation(summary = "获取 Fluss 集群详情", operationId = "getFlussCluster")
    @GetMapping("/{id}")
    public R<FlussCluster> detail(@PathVariable Long id) {
        return R.ok(flussClusterService.getRequired(id));
    }

    @Operation(summary = "创建 Fluss 集群", operationId = "createFlussCluster")
    @PostMapping
    public R<Void> create(@Valid @RequestBody FlussClusterRequest request) {
        flussClusterService.createCluster(toEntity(request));
        return R.ok();
    }

    @Operation(summary = "更新 Fluss 集群", operationId = "updateFlussCluster")
    @PutMapping("/{id}")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody FlussClusterRequest request) {
        flussClusterService.updateCluster(id, toEntity(request));
        return R.ok();
    }

    @Operation(summary = "检查 Fluss 集群连通性", operationId = "checkFlussCluster")
    @PostMapping("/{id}:check")
    public R<Boolean> check(@PathVariable Long id) {
        return R.ok(flussClusterService.checkCluster(id));
    }

    @Operation(summary = "删除 Fluss 集群", operationId = "deleteFlussCluster")
    @DeleteMapping("/{id}")
    public R<Void> delete(@PathVariable Long id) {
        flussClusterService.getRequired(id);
        flussClusterService.removeById(id);
        return R.ok();
    }

    private static FlussCluster toEntity(FlussClusterRequest request) {
        FlussCluster cluster = new FlussCluster();
        BeanUtils.copyProperties(request, cluster);
        return cluster;
    }
}
