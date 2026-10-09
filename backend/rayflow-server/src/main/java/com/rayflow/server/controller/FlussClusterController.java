package com.rayflow.server.controller;

import com.rayflow.server.security.RequireWorkspacePermission;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.rayflow.common.result.R;
import com.rayflow.server.converter.ResourceConverter;
import com.rayflow.server.model.request.resource.FlussClusterRequest;
import com.rayflow.server.model.response.resource.FlussClusterResponse;
import com.rayflow.server.model.entity.FlussCluster;
import com.rayflow.server.model.vo.PageRequestParams;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.service.FlussClusterService;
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
 * Fluss 集群管理
 */
@Tag(name = "Fluss Cluster Management")
@RestController
@RequestMapping("/api/fluss/clusters")
@RequiredArgsConstructor
@RequireWorkspacePermission("fluss")
public class FlussClusterController {

    private final FlussClusterService flussClusterService;

    @Operation(summary = "获取 Fluss 集群列表", operationId = "listFlussClusters")
    @GetMapping
    public R<PageResponse<FlussClusterResponse>> list(
            @RequestParam(name = "isPager", defaultValue = "0") int isPager,
            @RequestParam(name = "page", defaultValue = "1") int page,
            @RequestParam(name = "size", defaultValue = "10") int size) {
        PageRequestParams pagination = PageRequestParams.of(isPager, page, size);
        if (!pagination.isPaged()) {
            return R.ok(PageResponse.fromList(flussClusterService.listCurrentTenantClusters(), FlussClusterResponse::from));
        }
        IPage<FlussCluster> clusters = flussClusterService.pageCurrentTenantClusters(
                pagination.toPage()
        );
        return R.ok(PageResponse.fromPage(clusters, FlussClusterResponse::from));
    }

    @Operation(summary = "获取 Fluss 集群详情", operationId = "getFlussCluster")
    @GetMapping("/{id}")
    public R<FlussClusterResponse> detail(@PathVariable Long id) {
        return R.ok(FlussClusterResponse.from(flussClusterService.getRequired(id)));
    }

    @Operation(summary = "创建 Fluss 集群", operationId = "createFlussCluster")
    @PostMapping
    public R<Void> create(@Valid @RequestBody FlussClusterRequest request) {
        flussClusterService.createCluster(ResourceConverter.toEntity(request));
        return R.ok();
    }

    @Operation(summary = "更新 Fluss 集群", operationId = "updateFlussCluster")
    @PutMapping("/{id}")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody FlussClusterRequest request) {
        flussClusterService.updateCluster(id, ResourceConverter.toEntity(request));
        return R.ok();
    }

    @Operation(summary = "检查 Fluss 集群连通性", operationId = "checkFlussCluster")
    @PostMapping("/{id}:check")
    @RequireWorkspacePermission("fluss:test")
    public R<Boolean> check(@PathVariable Long id) {
        return R.ok(flussClusterService.checkCluster(id));
    }

    @Operation(summary = "删除 Fluss 集群", operationId = "deleteFlussCluster")
    @DeleteMapping("/{id}")
    public R<Void> delete(@PathVariable Long id) {
        flussClusterService.deleteCluster(id);
        return R.ok();
    }

}
