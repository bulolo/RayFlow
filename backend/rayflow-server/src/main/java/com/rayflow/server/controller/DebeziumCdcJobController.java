package com.rayflow.server.controller;

import com.rayflow.server.security.RequireWorkspacePermission;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.rayflow.common.result.R;
import com.rayflow.server.converter.ResourceConverter;
import com.rayflow.server.model.entity.DebeziumCdcJob;
import com.rayflow.server.model.request.resource.DebeziumCdcJobRequest;
import com.rayflow.server.model.response.resource.DebeziumCdcJobResponse;
import com.rayflow.server.model.response.resource.BatchOperationResponse;
import com.rayflow.server.model.vo.PageRequestParams;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.service.DebeziumCdcJobService;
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

import java.util.Map;

@Tag(name = "Debezium CDC Job Management")
@RestController
@RequestMapping("/api/debezium")
@RequiredArgsConstructor
@RequireWorkspacePermission("debezium")
public class DebeziumCdcJobController {

    private final DebeziumCdcJobService debeziumCdcJobService;

    @Operation(summary = "获取 Debezium CDC 作业列表", operationId = "listDebeziumCdcJobs")
    @GetMapping("/jobs")
    public R<PageResponse<DebeziumCdcJobResponse>> list(
            @RequestParam(name = "isPager", defaultValue = "1") int isPager,
            @RequestParam(name = "page", defaultValue = "1") int page,
            @RequestParam(name = "size", defaultValue = "10") int size,
            @RequestParam(name = "keyword", required = false) String keyword,
            @RequestParam(name = "status", required = false) String status,
            @RequestParam(name = "connectorId", required = false) Long connectorId,
            @RequestParam(name = "deploymentStatus", required = false) String deploymentStatus,
            @RequestParam(name = "sort", defaultValue = "jobName") String sort,
            @RequestParam(name = "order", defaultValue = "asc") String order) {
        PageRequestParams pagination = PageRequestParams.of(isPager, page, size);
        if (!pagination.isPaged()) {
            return R.ok(PageResponse.fromList(debeziumCdcJobService.listCurrentTenantJobs(
                    keyword, status, connectorId, deploymentStatus, sort, order)));
        }
        IPage<DebeziumCdcJobResponse> jobs = debeziumCdcJobService.pageCurrentTenantJobs(pagination.toPage(), keyword, status, connectorId, deploymentStatus, sort, order);
        return R.ok(PageResponse.fromPage(jobs));
    }

    @Operation(summary = "获取 Debezium CDC 作业详情", operationId = "getDebeziumCdcJob")
    @GetMapping("/jobs/{id}")
    public R<DebeziumCdcJobResponse> detail(@PathVariable Long id) {
        return R.ok(debeziumCdcJobService.getResponse(id));
    }

    @Operation(summary = "创建 Debezium CDC 作业", operationId = "createDebeziumCdcJob")
    @PostMapping("/jobs")
    public R<Void> create(@Valid @RequestBody DebeziumCdcJobRequest request) {
        debeziumCdcJobService.createJob(ResourceConverter.toEntity(request));
        return R.ok();
    }

    @Operation(summary = "更新 Debezium CDC 作业", operationId = "updateDebeziumCdcJob")
    @PutMapping("/jobs/{id}")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody DebeziumCdcJobRequest request) {
        debeziumCdcJobService.updateJob(id, ResourceConverter.toEntity(request));
        return R.ok();
    }

    @Operation(summary = "部署 Debezium CDC 作业配置到 Kafka Connect", operationId = "deployDebeziumCdcJob")
    @PostMapping("/jobs/{id}:deploy")
    @RequireWorkspacePermission("debezium:deploy")
    public R<Boolean> deploy(
            @PathVariable Long id,
            @RequestParam Long connectorId,
            @RequestParam(required = false) String snapshotMode) {
        return R.ok(debeziumCdcJobService.deployJob(id, connectorId, snapshotMode));
    }

    @Operation(summary = "重置 Debezium CDC 作业部署 offset 和 schema history", operationId = "resetDebeziumCdcJobDeployment")
    @PostMapping("/jobs/{id}:reset")
    @RequireWorkspacePermission("debezium:operate")
    public R<Map<String, Object>> reset(
            @PathVariable Long id,
            @RequestParam Long connectorId,
            @RequestParam(required = false) String offsetStorageTopic) {
        return R.ok(debeziumCdcJobService.resetJobDeployment(id, connectorId, offsetStorageTopic));
    }

    @Operation(summary = "卸载 Debezium CDC 作业部署", operationId = "uninstallDebeziumCdcJob")
    @PostMapping("/jobs/{id}:uninstall")
    @RequireWorkspacePermission("debezium:operate")
    public R<Boolean> uninstall(@PathVariable Long id, @RequestParam Long connectorId) {
        return R.ok(debeziumCdcJobService.uninstallJob(id, connectorId));
    }

    @Operation(summary = "同步 Debezium CDC 作业部署状态", operationId = "syncDebeziumCdcJobDeploymentStatus")
    @PostMapping("/jobs/{id}:sync-deployment-status")
    @RequireWorkspacePermission("debezium:read")
    public R<DebeziumCdcJobResponse> syncDeploymentStatus(@PathVariable Long id) {
        return R.ok(debeziumCdcJobService.syncDeploymentStatus(id));
    }

    @Operation(summary = "同步全部 Debezium CDC 作业部署状态", operationId = "syncAllDebeziumCdcJobDeploymentStatus")
    @PostMapping("/jobs:sync-deployment-status")
    @RequireWorkspacePermission("debezium:read")
    public R<BatchOperationResponse> syncAllDeploymentStatus() {
        return R.ok(debeziumCdcJobService.syncAllDeploymentStatus());
    }

    @Operation(summary = "检测 Debezium CDC 作业源表 CDC 状态", operationId = "checkDebeziumCdcJobSourceTableCdc")
    @PostMapping("/jobs/{id}:check-cdc")
    @RequireWorkspacePermission("debezium:check")
    public R<DebeziumCdcJobResponse.CdcCheckResult> checkSourceTableCdc(@PathVariable Long id) {
        return R.ok(debeziumCdcJobService.checkSourceTableCdc(id));
    }

    @Operation(summary = "批量检测 Debezium CDC 作业源表 CDC 状态", operationId = "checkAllDebeziumCdcJobSourceTableCdc")
    @PostMapping("/jobs:check-cdc")
    @RequireWorkspacePermission("debezium:check")
    public R<BatchOperationResponse> checkAllSourceTableCdc() {
        return R.ok(debeziumCdcJobService.checkAllSourceTableCdc());
    }

    @Operation(summary = "删除 Debezium CDC 作业", operationId = "deleteDebeziumCdcJob")
    @DeleteMapping("/jobs/{id}")
    @RequireWorkspacePermission("debezium:deploy")
    public R<Void> delete(@PathVariable Long id) {
        debeziumCdcJobService.deleteJob(id);
        return R.ok();
    }
}
