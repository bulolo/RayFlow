package com.rayflow.server.controller;

import com.rayflow.server.security.RequireWorkspacePermission;

import com.rayflow.common.result.R;
import com.rayflow.server.model.request.tenant.WorkspaceRoleRequest;
import com.rayflow.server.model.response.tenant.WorkspaceRoleResponse;
import com.rayflow.server.security.WorkspacePermissionCatalog;
import com.rayflow.server.service.WorkspaceRoleService;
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
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@Tag(name = "Workspace Role Management")
@RestController
@RequestMapping("/api/workspace/roles")
@RequiredArgsConstructor
@RequireWorkspacePermission("permission")
public class WorkspaceRoleController {

    private final WorkspaceRoleService workspaceRoleService;

    @Operation(summary = "获取当前工作空间角色列表", operationId = "listWorkspaceRoles")
    @RequireWorkspacePermission("permission:read")
    @GetMapping
    public R<List<WorkspaceRoleResponse>> list() {
        return R.ok(workspaceRoleService.listCurrentTenantRoles());
    }

    @Operation(summary = "获取工作空间角色详情", operationId = "getWorkspaceRole")
    @RequireWorkspacePermission("permission:read")
    @GetMapping("/{id}")
    public R<WorkspaceRoleResponse> get(@PathVariable Long id) {
        return R.ok(workspaceRoleService.getCurrentTenantRole(id));
    }

    @Operation(summary = "创建工作空间角色", operationId = "createWorkspaceRole")
    @RequireWorkspacePermission("permission:role")
    @PostMapping
    public R<WorkspaceRoleResponse> create(@Valid @RequestBody WorkspaceRoleRequest request) {
        return R.ok(workspaceRoleService.createRole(request));
    }

    @Operation(summary = "更新工作空间角色及权限项", operationId = "updateWorkspaceRole")
    @RequireWorkspacePermission("permission:role")
    @PutMapping("/{id}")
    public R<WorkspaceRoleResponse> update(
            @PathVariable Long id,
            @Valid @RequestBody WorkspaceRoleRequest request) {
        return R.ok(workspaceRoleService.updateRole(id, request));
    }

    @Operation(summary = "删除工作空间角色", operationId = "deleteWorkspaceRole")
    @RequireWorkspacePermission("permission:role")
    @DeleteMapping("/{id}")
    public R<Void> delete(@PathVariable Long id) {
        workspaceRoleService.deleteRole(id);
        return R.ok();
    }

    @Operation(summary = "获取可配置的权限目录", operationId = "getWorkspacePermissionCatalog")
    @RequireWorkspacePermission("permission:read")
    @GetMapping("/permission-catalog")
    public R<List<WorkspacePermissionCatalog.Module>> permissionCatalog() {
        return R.ok(WorkspacePermissionCatalog.modules());
    }
}
