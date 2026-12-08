package com.rayflow.server.controller;

import com.rayflow.server.security.RequireWorkspacePermission;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.rayflow.common.result.R;
import com.rayflow.server.converter.ResourceConverter;
import com.rayflow.server.model.entity.StarRocksDeploymentJob;
import com.rayflow.server.model.request.resource.StarRocksDeploymentJobRequest;
import com.rayflow.server.model.response.resource.StarRocksDeploymentJobResponse;
import com.rayflow.server.model.response.resource.BatchOperationResponse;
import com.rayflow.server.model.vo.PageRequestParams;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.service.StarRocksDeploymentJobService;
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

import java.util.List;

@Tag(name = "StarRocks Deployment Job Management")
@RestController
@RequestMapping("/api/starrocks")
@RequiredArgsConstructor
@RequireWorkspacePermission("starrocks")
public class StarRocksDeploymentJobController {

    private final StarRocksDeploymentJobService starRocksDeploymentJobService;

    @Operation(summary = "获取 StarRocks 部署作业列表", operationId = "listStarRocksDeploymentJobs")
    @GetMapping("/deployment-jobs")
    public R<PageResponse<StarRocksDeploymentJobResponse>> list(
            @RequestParam(name = "isPager", defaultValue = "1") int isPager,
            @RequestParam(name = "page", defaultValue = "1") int page,
            @RequestParam(name = "size", defaultValue = "10") int size,
            @RequestParam(name = "keyword", required = false) String keyword,
            @RequestParam(name = "group", required = false) String group) {
        PageRequestParams pagination = PageRequestParams.of(isPager, page, size);
        if (!pagination.isPaged()) {
            return R.ok(PageResponse.fromList(starRocksDeploymentJobService.listCurrentTenantJobs(keyword, group)));
        }
        IPage<StarRocksDeploymentJobResponse> jobs = starRocksDeploymentJobService.pageCurrentTenantJobs(pagination.toPage(), keyword, group);
        return R.ok(PageResponse.fromPage(jobs));
    }

    @Operation(summary = "获取 StarRocks 部署作业分组", operationId = "listStarRocksDeploymentJobGroups")
    @GetMapping("/deployment-jobs/groups")
    public R<List<String>> groups() {
        return R.ok(starRocksDeploymentJobService.listGroups());
    }

    @Operation(summary = "获取 StarRocks 部署作业详情", operationId = "getStarRocksDeploymentJob")
    @GetMapping("/deployment-jobs/{id}")
    public R<StarRocksDeploymentJobResponse> detail(@PathVariable Long id) {
        return R.ok(starRocksDeploymentJobService.getResponse(id));
    }

    @Operation(summary = "创建 StarRocks 部署作业", operationId = "createStarRocksDeploymentJob")
    @PostMapping("/deployment-jobs")
    public R<Void> create(@Valid @RequestBody StarRocksDeploymentJobRequest request) {
        starRocksDeploymentJobService.createJob(ResourceConverter.toEntity(request));
        return R.ok();
    }

    @Operation(summary = "更新 StarRocks 部署作业", operationId = "updateStarRocksDeploymentJob")
    @PutMapping("/deployment-jobs/{id}")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody StarRocksDeploymentJobRequest request) {
        starRocksDeploymentJobService.updateJob(id, ResourceConverter.toEntity(request));
        return R.ok();
    }

    @Operation(summary = "删除 StarRocks 部署作业", operationId = "deleteStarRocksDeploymentJob")
    @DeleteMapping("/deployment-jobs/{id}")
    public R<Void> delete(@PathVariable Long id) {
        starRocksDeploymentJobService.deleteJob(id);
        return R.ok();
    }

    @Operation(summary = "部署 StarRocks 作业到连接", operationId = "deployStarRocksDeploymentJob")
    @PostMapping("/deployment-jobs/{id}:deploy")
    public R<Boolean> deploy(@PathVariable Long id, @RequestParam Long connectionId) {
        return R.ok(starRocksDeploymentJobService.deployJob(id, connectionId));
    }

    @Operation(summary = "检测 StarRocks 部署作业状态", operationId = "checkStarRocksDeploymentJob")
    @PostMapping("/deployment-jobs/{id}:check")
    public R<Boolean> check(@PathVariable Long id, @RequestParam Long connectionId) {
        return R.ok(starRocksDeploymentJobService.checkDeployment(id, connectionId));
    }

    @Operation(summary = "同步 StarRocks 部署作业状态", operationId = "syncStarRocksDeploymentJobStatus")
    @PostMapping("/deployment-jobs/{id}:sync-deployment-status")
    @RequireWorkspacePermission("starrocks:read")
    public R<StarRocksDeploymentJobResponse> syncDeploymentStatus(@PathVariable Long id) {
        return R.ok(starRocksDeploymentJobService.syncDeploymentStatus(id));
    }

    @Operation(summary = "同步全部 StarRocks 部署作业状态", operationId = "syncAllStarRocksDeploymentJobStatus")
    @PostMapping("/deployment-jobs:sync-deployment-status")
    @RequireWorkspacePermission("starrocks:read")
    public R<BatchOperationResponse> syncAllDeploymentStatus() {
        return R.ok(starRocksDeploymentJobService.syncAllDeploymentStatus());
    }

    @Operation(summary = "卸载 StarRocks 部署作业", operationId = "dropStarRocksDeploymentJob")
    @PostMapping("/deployment-jobs/{id}:drop")
    public R<Boolean> drop(@PathVariable Long id, @RequestParam Long connectionId) {
        return R.ok(starRocksDeploymentJobService.dropDeployment(id, connectionId));
    }
}
