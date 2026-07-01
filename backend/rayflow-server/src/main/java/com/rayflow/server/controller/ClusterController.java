package com.rayflow.server.controller;

import com.rayflow.common.result.R;
import com.rayflow.server.model.dto.FlinkClusterCheckResponse;
import com.rayflow.server.model.dto.FlinkClusterRequest;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.service.FlinkClusterService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.BeanUtils;
import org.springframework.web.bind.annotation.*;

/**
 * Flink 集群管理
 */
@Tag(name = "Flink Cluster Management")
@RestController
@RequestMapping("/api/flink/clusters")
@RequiredArgsConstructor
public class ClusterController {

    private final FlinkClusterService clusterService;

    @Operation(summary = "获取集群列表", operationId = "listFlinkClusters")
    @GetMapping
    public R<PageResponse<FlinkCluster>> list(
            @RequestParam(name = "is_pager", defaultValue = "0") int isPager,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "10") int size) {
        return R.ok(PageResponse.of(clusterService.listCurrentTenantClusters(), isPager, page, size));
    }

    @Operation(summary = "获取集群详情", operationId = "getFlinkCluster")
    @GetMapping("/{id}")
    public R<FlinkCluster> detail(@PathVariable Long id) {
        return R.ok(clusterService.getRequired(id));
    }

    @Operation(summary = "添加集群", operationId = "createFlinkCluster")
    @PostMapping
    public R<Void> create(@Valid @RequestBody FlinkClusterRequest request) {
        clusterService.createCluster(toEntity(request));
        return R.ok();
    }

    @Operation(summary = "更新集群", operationId = "updateFlinkCluster")
    @PutMapping("/{id}")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody FlinkClusterRequest request) {
        clusterService.updateCluster(id, toEntity(request));
        return R.ok();
    }

    @Operation(summary = "检查集群连通性", operationId = "checkFlinkCluster")
    @PostMapping("/{id}:check")
    public R<FlinkClusterCheckResponse> check(@PathVariable Long id) {
        return R.ok(clusterService.checkCluster(id));
    }

    @Operation(summary = "删除集群", operationId = "deleteFlinkCluster")
    @DeleteMapping("/{id}")
    public R<Void> delete(@PathVariable Long id) {
        clusterService.deleteCluster(id);
        return R.ok();
    }

    private static FlinkCluster toEntity(FlinkClusterRequest request) {
        FlinkCluster cluster = new FlinkCluster();
        BeanUtils.copyProperties(request, cluster);
        if (cluster.getStatus() == null || cluster.getStatus().isBlank()) {
            cluster.setStatus("RUNNING");
        }
        return cluster;
    }
}
