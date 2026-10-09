package com.rayflow.server.controller;

import com.rayflow.server.security.RequireWorkspacePermission;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.rayflow.common.result.R;
import com.rayflow.server.converter.ResourceConverter;
import com.rayflow.server.model.entity.KafkaCluster;
import com.rayflow.server.model.request.resource.KafkaClusterRequest;
import com.rayflow.server.model.response.resource.KafkaClusterResponse;
import com.rayflow.server.model.vo.PageRequestParams;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.service.KafkaAdminService;
import com.rayflow.server.service.KafkaClusterService;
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

@Tag(name = "Kafka Cluster Management")
@RestController
@RequestMapping("/api/kafka/clusters")
@RequiredArgsConstructor
@RequireWorkspacePermission("kafka")
public class KafkaClusterController {

    private final KafkaClusterService kafkaClusterService;
    private final KafkaAdminService kafkaAdminService;

    @Operation(summary = "获取 Kafka 集群列表", operationId = "listKafkaClusters")
    @GetMapping
    public R<PageResponse<KafkaClusterResponse>> list(
            @RequestParam(name = "isPager", defaultValue = "0") int isPager,
            @RequestParam(name = "page", defaultValue = "1") int page,
            @RequestParam(name = "size", defaultValue = "10") int size) {
        PageRequestParams pagination = PageRequestParams.of(isPager, page, size);
        if (!pagination.isPaged()) {
            return R.ok(PageResponse.fromList(kafkaClusterService.listCurrentTenantClusters(), KafkaClusterResponse::from));
        }
        IPage<KafkaCluster> clusters = kafkaClusterService.pageCurrentTenantClusters(pagination.toPage());
        return R.ok(PageResponse.fromPage(clusters, KafkaClusterResponse::from));
    }

    @Operation(summary = "获取 Kafka 集群详情", operationId = "getKafkaCluster")
    @GetMapping("/{id}")
    public R<KafkaClusterResponse> detail(@PathVariable Long id) {
        return R.ok(KafkaClusterResponse.from(kafkaClusterService.getRequired(id)));
    }

    @Operation(summary = "创建 Kafka 集群", operationId = "createKafkaCluster")
    @PostMapping
    public R<Void> create(@Valid @RequestBody KafkaClusterRequest request) {
        kafkaClusterService.createCluster(ResourceConverter.toEntity(request));
        return R.ok();
    }

    @Operation(summary = "更新 Kafka 集群", operationId = "updateKafkaCluster")
    @PutMapping("/{id}")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody KafkaClusterRequest request) {
        kafkaClusterService.updateCluster(id, ResourceConverter.toEntity(request));
        return R.ok();
    }

    @Operation(summary = "检查 Kafka 集群连通性", operationId = "checkKafkaCluster")
    @PostMapping("/{id}:check")
    public R<Boolean> check(@PathVariable Long id) {
        return R.ok(kafkaAdminService.checkCluster(id));
    }

    @Operation(summary = "删除 Kafka 集群", operationId = "deleteKafkaCluster")
    @DeleteMapping("/{id}")
    public R<Void> delete(@PathVariable Long id) {
        kafkaClusterService.deleteCluster(id);
        return R.ok();
    }
}
