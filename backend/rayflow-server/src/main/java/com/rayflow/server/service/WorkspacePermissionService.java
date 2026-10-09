package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.WorkspaceRolePermissionMapper;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.enums.PlatformRole;
import com.rayflow.server.model.response.tenant.WorkspacePermissionResponse;
import com.rayflow.server.security.WorkspacePermissionCatalog;
import com.rayflow.server.security.WorkspaceRoleDefaults;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Map;

@Service
@RequiredArgsConstructor
public class WorkspacePermissionService {

    private static final List<String> JOB_PERMISSION_MODULES = List.of(
            "flink-job", "shell-job", "starrocks-sql-job");
    private static final List<String> JOB_TYPES = List.of("SQL", "JAR", "SHELL", "STARROCKS_SQL");
    private static final Map<String, String> JOB_TYPE_MODULES = Map.of(
            "SQL", "flink-job", "JAR", "flink-job",
            "SHELL", "shell-job", "STARROCKS_SQL", "starrocks-sql-job");

    private final WorkspaceRolePermissionMapper permissionMapper;
    private final TenantAccessService tenantAccessService;
    private final TenantUserService tenantUserService;

    public WorkspacePermissionResponse currentPermissions() {
        PermissionSnapshot snapshot = snapshot();
        return new WorkspacePermissionResponse(
                snapshot.platformAdmin(),
                snapshot.workspaceAdmin(),
                snapshot.permissionKeys());
    }

    public boolean hasPermission(String permissionKey) {
        PermissionSnapshot snapshot = snapshot();
        return snapshot.platformAdmin()
                || snapshot.workspaceAdmin()
                || snapshot.permissionKeys().contains(permissionKey);
    }

    public void requirePermission(String permissionKey) {
        if (!hasPermission(permissionKey)) {
            throw forbidden("缺少工作空间操作权限：" + permissionKey);
        }
    }

    public void requireAnyPermission(List<String> permissionKeys) {
        if (permissionKeys.stream().noneMatch(this::hasPermission)) {
            throw forbidden("当前工作空间角色未授予此操作");
        }
    }

    public void requireAllPermissions(List<String> permissionKeys) {
        for (String permissionKey : permissionKeys) {
            requirePermission(permissionKey);
        }
    }

    public List<String> jobTypesWithPermission(String action) {
        PermissionSnapshot snapshot = snapshot();
        if (snapshot.platformAdmin() || snapshot.workspaceAdmin()) {
            return JOB_TYPES;
        }
        return JOB_TYPES.stream()
                .filter(jobType -> snapshot.permissionKeys().contains(
                        JOB_TYPE_MODULES.get(jobType) + ":" + action))
                .toList();
    }

    public void requireJobPermission(String jobType, String action) {
        String module = JOB_TYPE_MODULES.get(jobType == null ? "" : jobType.trim().toUpperCase());
        if (module == null) {
            throw forbidden("无法识别作业类型，拒绝当前操作");
        }
        requirePermission(module + ":" + action);
    }

    public void requirePermissionForAllJobTypes(String action) {
        requireAllPermissions(JOB_PERMISSION_MODULES.stream()
                .map(module -> module + ":" + action)
                .toList());
    }

    public void requireWorkspaceAdminForUnmappedEndpoint() {
        PermissionSnapshot snapshot = snapshot();
        if (!snapshot.platformAdmin() && !snapshot.workspaceAdmin()) {
            throw forbidden("该接口尚未配置工作空间权限");
        }
    }

    public boolean isWorkspaceAdmin() {
        PermissionSnapshot snapshot = snapshot();
        return snapshot.platformAdmin() || snapshot.workspaceAdmin();
    }

    private PermissionSnapshot snapshot() {
        User user = tenantAccessService.requireCurrentUser();
        boolean platformAdmin = PlatformRole.SUPER_ADMIN.equalsIgnoreCase(user.getRole());
        if (platformAdmin) {
            return new PermissionSnapshot(true, true, WorkspacePermissionCatalog.allKeys());
        }

        Tenant tenant = tenantAccessService.requireCurrentTenant();
        tenantUserService.getRequiredMembership(tenant.getId(), user.getId());
        List<String> systemRoleKeys = permissionMapper.selectAssignedSystemRoleKeys(tenant.getId(), user.getId());
        boolean workspaceAdmin = systemRoleKeys.contains(WorkspaceRoleDefaults.ADMIN);
        List<String> permissionKeys = workspaceAdmin
                ? WorkspacePermissionCatalog.allKeys()
                : permissionMapper.selectEffectivePermissionKeys(tenant.getId(), user.getId());
        return new PermissionSnapshot(false, workspaceAdmin, permissionKeys);
    }

    private static BusinessException forbidden(String message) {
        return new BusinessException(ResultCode.FORBIDDEN.getCode(), message);
    }

    private record PermissionSnapshot(boolean platformAdmin, boolean workspaceAdmin, List<String> permissionKeys) {
    }
}
