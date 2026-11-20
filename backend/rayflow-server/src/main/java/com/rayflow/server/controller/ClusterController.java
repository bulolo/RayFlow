package com.rayflow.server.controller;

import com.rayflow.server.security.RequireWorkspacePermission;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.rayflow.common.result.R;
import com.rayflow.server.converter.FlinkClusterConverter;
import com.rayflow.server.model.request.flink.FlinkClusterRequest;
import com.rayflow.server.model.response.flink.FlinkClusterCheckResponse;
import com.rayflow.server.model.response.flink.FlinkClusterOverviewResponse;
import com.rayflow.server.model.response.flink.FlinkClusterResponse;
import com.rayflow.server.model.response.flink.FlinkRuntimeLogContentResponse;
import com.rayflow.server.model.response.flink.FlinkRuntimeLogsResponse;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.vo.PageRequestParams;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.service.FlinkClusterService;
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
 * Flink 运行时管理
 */
@Tag(name = "Flink Runtime Management")
@RestController
@RequestMapping("/api/flink/runtimes")
@RequiredArgsConstructor
@RequireWorkspacePermission("flink-runtime")
public class ClusterController {

    private final FlinkClusterService clusterService;

    @Operation(summary = "获取运行时列表", operationId = "listFlinkRuntimes")
    @GetMapping
    public R<PageResponse<FlinkClusterResponse>> list(
            @RequestParam(name = "isPager", defaultValue = "0") int isPager,
            @RequestParam(name = "page", defaultValue = "1") int page,
            @RequestParam(name = "size", defaultValue = "10") int size,
            jakarta.servlet.http.HttpServletResponse response) {
        response.setHeader("Cache-Control", "no-store");
        PageRequestParams pagination = PageRequestParams.of(isPager, page, size);
        var responseMapper = clusterService.responseMapper();
        if (!pagination.isPaged()) {
            return R.ok(PageResponse.fromList(clusterService.listCurrentTenantClusters(), responseMapper));
        }
        IPage<FlinkCluster> clusters = clusterService.pageCurrentTenantClusters(
                pagination.toPage()
        );
        return R.ok(PageResponse.fromPage(clusters, responseMapper));
    }

    @Operation(summary = "获取运行时详情", operationId = "getFlinkRuntime")
    @GetMapping("/{id}")
    public R<FlinkClusterResponse> detail(@PathVariable Long id,
            jakarta.servlet.http.HttpServletResponse response) {
        response.setHeader("Cache-Control", "no-store");
        return R.ok(clusterService.toResponse(clusterService.getRequired(id)));
    }

    @Operation(summary = "查看引用运行时的作业", operationId = "listFlinkRuntimeReferences")
    @GetMapping("/{id}/references")
    public R<PageResponse<com.rayflow.server.model.response.flink.FlinkRuntimeReferenceResponse>> references(
            @PathVariable Long id,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(required = false) String keyword) {
        return R.ok(PageResponse.fromPage(clusterService.listRuntimeReferences(id, page, size, keyword),
                com.rayflow.server.model.response.flink.FlinkRuntimeReferenceResponse::from));
    }

    @Operation(summary = "导出运行时保存的 Kube Config", operationId = "exportFlinkRuntimeKubeConfig")
    @PostMapping("/{id}:export-kube-config")
    @RequireWorkspacePermission("flink-runtime:transfer")
    public R<java.util.Map<String, String>> exportKubeConfig(@PathVariable Long id,
            jakarta.servlet.http.HttpServletResponse response) {
        response.setHeader("Cache-Control", "no-store");
        return R.ok(java.util.Map.of("kubeConfigRef", clusterService.exportKubeConfig(id)));
    }

    @Operation(summary = "添加运行时", operationId = "createFlinkRuntime")
    @PostMapping
    public R<Void> create(@Valid @RequestBody FlinkClusterRequest request) {
        clusterService.createCluster(FlinkClusterConverter.toEntity(request));
        return R.ok();
    }

    @Operation(summary = "更新运行时", operationId = "updateFlinkRuntime")
    @PutMapping("/{id}")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody FlinkClusterRequest request) {
        clusterService.updateCluster(id, FlinkClusterConverter.toEntity(request));
        return R.ok();
    }

    @Operation(summary = "检查运行时连通性", operationId = "checkFlinkRuntime")
    @PostMapping("/{id}:check")
    @RequireWorkspacePermission("flink-runtime:test")
    public R<FlinkClusterCheckResponse> check(@PathVariable Long id) {
        return R.ok(clusterService.checkCluster(id));
    }

    @Operation(summary = "独立检查 SQL Gateway 连通性", operationId = "checkFlinkGateway")
    @PostMapping("/{id}/gateway:check")
    @RequireWorkspacePermission("flink-runtime:test")
    public R<String> checkGateway(@PathVariable Long id) {
        return R.ok(clusterService.checkGateway(id));
    }

    @Operation(summary = "获取运行时状态概览", operationId = "getFlinkRuntimeOverview")
    @GetMapping("/{id}/overview")
    public R<FlinkClusterOverviewResponse> getOverview(@PathVariable Long id) {
        return R.ok(clusterService.getClusterOverview(id));
    }

    @Operation(summary = "启动 K8s Session 运行时", operationId = "startFlinkSessionRuntime")
    @PostMapping("/{id}:start")
    public R<FlinkClusterCheckResponse> startSession(@PathVariable Long id) {
        return R.ok(clusterService.startSession(id));
    }

    @Operation(summary = "停止空闲 K8s Session 运行时", operationId = "stopFlinkSessionRuntime")
    @PostMapping("/{id}:stop")
    public R<FlinkClusterCheckResponse> stopSession(@PathVariable Long id) {
        return R.ok(clusterService.stopSession(id));
    }

    @Operation(summary = "强制清理不可用的 K8s Session 资源", operationId = "forceCleanupFlinkSessionRuntime")
    @PostMapping("/{id}:force-cleanup")
    @RequireWorkspacePermission("flink-runtime:session")
    public R<FlinkClusterCheckResponse> forceCleanupSession(@PathVariable Long id) {
        return R.ok(clusterService.forceCleanupSession(id));
    }

    @Operation(summary = "独立启动 K8s Session SQL Gateway", operationId = "startFlinkSessionGateway")
    @PostMapping("/{id}/gateway:start")
    public R<FlinkClusterCheckResponse> startGateway(@PathVariable Long id) {
        return R.ok(clusterService.controlSessionGateway(id, true));
    }

    @Operation(summary = "独立关闭 K8s Session SQL Gateway（断开查询会话）", operationId = "stopFlinkSessionGateway")
    @PostMapping("/{id}/gateway:stop")
    public R<FlinkClusterCheckResponse> stopGateway(@PathVariable Long id) {
        return R.ok(clusterService.controlSessionGateway(id, false));
    }

    @Operation(summary = "保存 SQL Gateway 资源配置（不重启）", operationId = "updateFlinkGatewayResources")
    @PutMapping("/{id}/gateway/resources")
    public R<Void> updateGatewayResources(@PathVariable Long id,
            @Valid @RequestBody com.rayflow.server.model.request.flink.GatewayResourceRequest request) {
        var settings = new com.rayflow.server.model.entity.FlinkCluster();
        settings.setGatewayCpuRequest(request.getGatewayCpuRequest());
        settings.setGatewayCpuLimit(request.getGatewayCpuLimit());
        settings.setGatewayMemoryRequestMiB(request.getGatewayMemoryRequestMiB());
        settings.setGatewayMemoryLimitMiB(request.getGatewayMemoryLimitMiB());
        settings.setGatewayHeapMiB(request.getGatewayHeapMiB());
        clusterService.updateGatewayResources(id, settings);
        return R.ok();
    }

    @Operation(summary = "获取 Session 运行时日志列表", operationId = "listFlinkRuntimeLogs")
    @GetMapping("/{id}/logs")
    public R<FlinkRuntimeLogsResponse> logs(@PathVariable Long id) {
        return R.ok(clusterService.getRuntimeLogs(id));
    }

    @Operation(summary = "读取 Session 运行时日志", operationId = "getFlinkRuntimeLogContent")
    @GetMapping("/{id}/logs/content")
    public R<FlinkRuntimeLogContentResponse> logContent(
            @PathVariable Long id,
            @RequestParam String processType,
            @RequestParam(required = false) String processId,
            @RequestParam String fileName) {
        return R.ok(clusterService.getRuntimeLogContent(id, processType, processId, fileName));
    }

    @Operation(summary = "删除运行时", operationId = "deleteFlinkRuntime")
    @DeleteMapping("/{id}")
    public R<Void> delete(@PathVariable Long id) {
        clusterService.deleteCluster(id);
        return R.ok();
    }

}
