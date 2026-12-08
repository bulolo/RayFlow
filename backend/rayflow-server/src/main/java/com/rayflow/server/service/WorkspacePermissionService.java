package com.rayflow.server.service;

import com.rayflow.server.model.enums.JobTypeCompatibility;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.WorkspaceRolePermissionMapper;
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

    private static final List<String> JOB_TYPES = List.of("SQL", "JAR", "SHELL", "DB_SQL", "FLINK_UDF");
    private static final Map<String, String> JOB_TYPE_MODULES = Map.of(
            "SQL", "flink-job", "JAR", "flink-job",
            "SHELL", "shell-job", "DB_SQL", WorkspacePermissionCatalog.DB_SQL_JOB, "FLINK_UDF", "flink-job");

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
        return hasPermission(snapshot(), permissionKey);
    }

    private boolean hasPermission(PermissionSnapshot snapshot, String permissionKey) {
        return snapshot.platformAdmin()
                || snapshot.workspaceAdmin()
                || snapshot.permissionKeys().contains(permissionKey);
    }

    public void requirePermission(String permissionKey) {
        if (!hasPermission(permissionKey)) {
            throw forbidden("缺少工作空间操作权限：" + permissionKey);
        }
    }

    public void requirePermissionForTenant(String permissionKey, Long tenantId) {
        if (!hasPermission(snapshot(tenantId), permissionKey)) {
            throw forbidden("缺少工作空间操作权限：" + permissionKey);
        }
    }

    public void requireAllPermissions(List<String> permissionKeys) {
        PermissionSnapshot snapshot = snapshot();
        for (String permissionKey : permissionKeys) {
            if (!hasPermission(snapshot, permissionKey)) {
                throw forbidden("缺少工作空间操作权限：" + permissionKey);
            }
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
        requirePermission(jobPermissionKey(jobType, action));
    }

    public void requireJobPermissionForTenant(String jobType, String action, Long tenantId) {
        requirePermissionForTenant(jobPermissionKey(jobType, action), tenantId);
    }

    private String jobPermissionKey(String jobType, String action) {
        String module = JOB_TYPE_MODULES.get(jobType == null ? "" : JobTypeCompatibility.normalizeType(jobType.trim().toUpperCase(java.util.Locale.ROOT)));
        if (module == null) {
            throw forbidden("无法识别作业类型，拒绝当前操作");
        }
        return module + ":" + action;
    }

    public void requirePermissionForAllJobTypes(String action) {
        requireAllPermissions(JOB_TYPE_MODULES.values().stream().distinct().sorted()
                .map(module -> module + ":" + action)
                .toList());
    }

    public void requireWorkspaceAdminForUnmappedEndpoint() {
        PermissionSnapshot snapshot = snapshot();
        if (!snapshot.platformAdmin() && !snapshot.workspaceAdmin()) {
            throw forbidden("该接口尚未配置工作空间权限");
        }
    }

    private PermissionSnapshot snapshot() {
        return snapshot(null);
    }

    private PermissionSnapshot snapshot(Long tenantId) {
        User user = tenantAccessService.requireCurrentUser();
        boolean platformAdmin = PlatformRole.SUPER_ADMIN.equalsIgnoreCase(user.getRole());
        if (platformAdmin) {
            return new PermissionSnapshot(true, true, WorkspacePermissionCatalog.allKeys());
        }

        Long workspaceId = tenantId == null ? tenantAccessService.requireCurrentTenant().getId() : tenantId;
        tenantUserService.getRequiredMembership(workspaceId, user.getId());
        List<String> systemRoleKeys = permissionMapper.selectAssignedSystemRoleKeys(workspaceId, user.getId());
        boolean workspaceAdmin = systemRoleKeys.contains(WorkspaceRoleDefaults.ADMIN);
        List<String> permissionKeys = workspaceAdmin
                ? WorkspacePermissionCatalog.allKeys()
                : permissionMapper.selectEffectivePermissionKeys(workspaceId, user.getId());
        return new PermissionSnapshot(false, workspaceAdmin, permissionKeys);
    }

    private static BusinessException forbidden(String message) {
        return new BusinessException(ResultCode.FORBIDDEN.getCode(), message);
    }

    private record PermissionSnapshot(boolean platformAdmin, boolean workspaceAdmin, List<String> permissionKeys) {
    }
}
