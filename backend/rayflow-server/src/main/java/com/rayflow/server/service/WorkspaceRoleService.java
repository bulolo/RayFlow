package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.WorkspaceRoleMapper;
import com.rayflow.server.mapper.WorkspaceRolePermissionMapper;
import com.rayflow.server.mapper.TenantUserRoleMapper;
import com.rayflow.server.model.entity.WorkspaceRole;
import com.rayflow.server.model.entity.WorkspaceRolePermission;
import com.rayflow.server.model.entity.TenantUserRole;
import com.rayflow.server.model.request.tenant.WorkspaceRoleRequest;
import com.rayflow.server.model.response.tenant.WorkspaceRoleResponse;
import com.rayflow.server.security.WorkspacePermissionCatalog;
import com.rayflow.server.security.WorkspaceRoleDefaults;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

@Service
@RequiredArgsConstructor
public class WorkspaceRoleService extends ServiceImpl<WorkspaceRoleMapper, WorkspaceRole> {

    private final WorkspaceRolePermissionMapper permissionMapper;
    private final TenantUserRoleMapper assignmentMapper;
    private final TenantAccessService tenantAccessService;
    private final WorkspacePermissionService workspacePermissionService;

    public List<WorkspaceRoleResponse> listCurrentTenantRoles() {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        List<WorkspaceRole> roles = lambdaQuery()
                .eq(WorkspaceRole::getTenantId, tenantId)
                .orderByAsc(WorkspaceRole::getRoleName)
                .orderByAsc(WorkspaceRole::getId)
                .list();
        return toResponses(tenantId, roles);
    }

    public WorkspaceRoleResponse getCurrentTenantRole(Long id) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        return toResponses(tenantId, List.of(getRequired(id, tenantId))).get(0);
    }

    @Transactional
    public WorkspaceRoleResponse createRole(WorkspaceRoleRequest request) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        String name = normalizeName(request.getName());
        validateUniqueName(name, tenantId, null);
        List<String> permissionKeys = normalizePermissionKeys(request.getPermissionKeys());
        workspacePermissionService.requirePermission("permission:role");
        if (!permissionKeys.isEmpty()) {
            workspacePermissionService.requirePermission("permission:grant");
        }

        WorkspaceRole role = new WorkspaceRole();
        role.setTenantId(tenantId);
        role.setPermissionsInitialized(true);
        role.setRoleName(name);
        role.setDescription(trimToEmpty(request.getDescription()));
        role.setCreatedBy(tenantAccessService.requireCurrentUser().getId());
        save(role);
        savePermissions(tenantId, role.getId(), permissionKeys);
        return toResponses(tenantId, List.of(role)).get(0);
    }

    @Transactional
    public WorkspaceRoleResponse updateRole(Long id, WorkspaceRoleRequest request) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        WorkspaceRole role = getRequired(id, tenantId);
        if (WorkspaceRoleDefaults.ADMIN.equals(role.getSystemKey())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "管理员角色权限固定为全部权限，不能修改");
        }
        String name = normalizeName(request.getName());
        validateUniqueName(name, tenantId, id);
        List<String> currentPermissionKeys = permissionMapper.selectList(new LambdaQueryWrapper<WorkspaceRolePermission>()
                        .eq(WorkspaceRolePermission::getTenantId, tenantId)
                        .eq(WorkspaceRolePermission::getRoleId, role.getId()))
                .stream()
                .map(WorkspaceRolePermission::getPermissionKey)
                .toList();
        List<String> permissionKeys = request.getPermissionKeys() == null
                ? WorkspacePermissionCatalog.orderedKeys(currentPermissionKeys)
                : normalizePermissionKeys(request.getPermissionKeys());
        boolean metadataChanged = !role.getRoleName().equals(name)
                || !trimToEmpty(role.getDescription()).equals(trimToEmpty(request.getDescription()));
        boolean permissionsChanged = !new LinkedHashSet<>(currentPermissionKeys)
                .equals(new LinkedHashSet<>(permissionKeys));
        if (metadataChanged) {
            workspacePermissionService.requirePermission("permission:role");
        }
        if (permissionsChanged) {
            workspacePermissionService.requirePermission("permission:grant");
        }
        if (!metadataChanged && !permissionsChanged) {
            return toResponses(tenantId, List.of(role)).get(0);
        }

        if (metadataChanged) {
            role.setRoleName(name);
            role.setDescription(trimToEmpty(request.getDescription()));
            updateById(role);
        }
        if (permissionsChanged) {
            permissionMapper.delete(new LambdaQueryWrapper<WorkspaceRolePermission>()
                    .eq(WorkspaceRolePermission::getTenantId, tenantId)
                    .eq(WorkspaceRolePermission::getRoleId, role.getId()));
            savePermissions(tenantId, role.getId(), permissionKeys);
        }
        return toResponses(tenantId, List.of(role)).get(0);
    }

    @Transactional
    public void deleteRole(Long id) {
        workspacePermissionService.requirePermission("permission:role");
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        WorkspaceRole role = getRequired(id, tenantId);
        if (assignmentMapper.selectCount(new LambdaQueryWrapper<TenantUserRole>()
                .eq(TenantUserRole::getTenantId, tenantId)
                .eq(TenantUserRole::getRoleId, role.getId())) > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "该角色仍分配给成员，请先解除成员分配");
        }
        if (role.getSystemKey() != null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "预置角色不能删除");
        }
        permissionMapper.delete(new LambdaQueryWrapper<WorkspaceRolePermission>()
                .eq(WorkspaceRolePermission::getTenantId, tenantId)
                .eq(WorkspaceRolePermission::getRoleId, role.getId()));
        if (!removeById(role.getId())) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
    }

    private WorkspaceRole getRequired(Long id, Long tenantId) {
        WorkspaceRole role = lambdaQuery()
                .eq(WorkspaceRole::getId, id)
                .eq(WorkspaceRole::getTenantId, tenantId)
                .one();
        if (role == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return role;
    }

    private List<WorkspaceRoleResponse> toResponses(Long tenantId, List<WorkspaceRole> roles) {
        if (roles.isEmpty()) {
            return List.of();
        }
        List<Long> roleIds = roles.stream().map(WorkspaceRole::getId).toList();
        Map<Long, List<String>> permissionsByRole = new LinkedHashMap<>();
        permissionMapper.selectList(new LambdaQueryWrapper<WorkspaceRolePermission>()
                        .eq(WorkspaceRolePermission::getTenantId, tenantId)
                        .in(WorkspaceRolePermission::getRoleId, roleIds))
                .forEach(permission -> permissionsByRole
                        .computeIfAbsent(permission.getRoleId(), ignored -> new ArrayList<>())
                        .add(permission.getPermissionKey()));
        Map<Long, Integer> memberCounts = assignmentMapper.selectList(new LambdaQueryWrapper<TenantUserRole>()
                        .eq(TenantUserRole::getTenantId, tenantId)
                        .in(TenantUserRole::getRoleId, roleIds))
                .stream()
                .collect(java.util.stream.Collectors.groupingBy(
                        TenantUserRole::getRoleId, java.util.stream.Collectors.summingInt(ignored -> 1)));
        return roles.stream()
                .map(role -> toResponse(role, WorkspacePermissionCatalog.orderedKeys(
                        WorkspaceRoleDefaults.ADMIN.equals(role.getSystemKey())
                                ? WorkspacePermissionCatalog.allKeys()
                                : permissionsByRole.getOrDefault(role.getId(), List.of())),
                        memberCounts.getOrDefault(role.getId(), 0)))
                .toList();
    }

    private static WorkspaceRoleResponse toResponse(
            WorkspaceRole role, List<String> permissionKeys, Integer assignedMemberCount) {
        return WorkspaceRoleResponse.builder()
                .id(role.getId())
                .systemKey(role.getSystemKey())
                .name(role.getRoleName())
                .description(role.getDescription())
                .permissionKeys(permissionKeys)
                .permissionCount(permissionKeys.size())
                .assignedMemberCount(assignedMemberCount)
                .createdAt(role.getCreatedAt())
                .updatedAt(role.getUpdatedAt())
                .build();
    }

    private void validateUniqueName(String name, Long tenantId, Long currentRoleId) {
        QueryWrapper<WorkspaceRole> query = new QueryWrapper<WorkspaceRole>()
                .eq("tenant_id", tenantId)
                .apply("LOWER(role_name) = {0}", name.toLowerCase(Locale.ROOT));
        if (currentRoleId != null) {
            query.ne("id", currentRoleId);
        }
        if (count(query) > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "当前工作空间已存在同名角色");
        }
    }

    private static List<String> normalizePermissionKeys(Collection<String> requestedKeys) {
        if (requestedKeys == null || requestedKeys.isEmpty()) {
            return List.of();
        }
        Set<String> uniqueKeys = new LinkedHashSet<>();
        for (String key : requestedKeys) {
            String normalized = WorkspacePermissionCatalog.canonicalKey(key == null ? "" : key.trim());
            if (!WorkspacePermissionCatalog.contains(normalized)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "未知权限项：" + normalized);
            }
            uniqueKeys.add(normalized);
            if (!normalized.endsWith(":read")) {
                uniqueKeys.add(normalized.substring(0, normalized.indexOf(':')) + ":read");
            }
        }
        return WorkspacePermissionCatalog.orderedKeys(uniqueKeys);
    }

    private void savePermissions(Long tenantId, Long roleId, List<String> permissionKeys) {
        if (permissionKeys.isEmpty()) {
            return;
        }
        List<WorkspaceRolePermission> permissions = permissionKeys.stream().map(key -> {
            WorkspaceRolePermission permission = new WorkspaceRolePermission();
            permission.setTenantId(tenantId);
            permission.setRoleId(roleId);
            permission.setPermissionKey(key);
            return permission;
        }).toList();
        permissions.forEach(permissionMapper::insert);
    }

    private static String normalizeName(String value) {
        if (!StringUtils.hasText(value)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "角色名称不能为空");
        }
        return value.trim();
    }

    private static String trimToEmpty(String value) {
        return StringUtils.hasText(value) ? value.trim() : "";
    }
}
