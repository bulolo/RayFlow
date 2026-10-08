package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.rayflow.server.mapper.WorkspaceRoleMapper;
import com.rayflow.server.mapper.WorkspaceRolePermissionMapper;
import com.rayflow.server.model.entity.WorkspaceRole;
import com.rayflow.server.model.entity.WorkspaceRolePermission;
import com.rayflow.server.security.WorkspaceRoleDefaults;
import com.rayflow.server.mapper.TenantMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
@Order(19)
public class WorkspaceRoleProvisioner implements ApplicationRunner {

    private final WorkspaceRoleMapper roleMapper;
    private final WorkspaceRolePermissionMapper permissionMapper;
    private final TenantMapper tenantMapper;

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        tenantMapper.selectList(null).forEach(tenant -> ensureDefaults(tenant.getId()));
    }

    @Transactional
    public void ensureDefaults(Long tenantId) {
        WorkspaceRoleDefaults.roles().forEach(role -> ensureRole(tenantId, role));
    }

    @Transactional
    public WorkspaceRole ensureRole(Long tenantId, WorkspaceRoleDefaults.Role defaults) {
        WorkspaceRole role = roleMapper.selectOne(new LambdaQueryWrapper<WorkspaceRole>()
                .eq(WorkspaceRole::getTenantId, tenantId)
                .eq(WorkspaceRole::getSystemKey, defaults.key())
                .last("LIMIT 1"));
        if (role == null) {
            role = new WorkspaceRole();
            role.setTenantId(tenantId);
            role.setSystemKey(defaults.key());
            role.setRoleName(defaults.name());
            role.setDescription(defaults.description());
            role.setPermissionsInitialized(false);
            roleMapper.insert(role);
        }
        if (!Boolean.TRUE.equals(role.getPermissionsInitialized())) {
            for (String permissionKey : defaults.permissionKeys()) {
                WorkspaceRolePermission permission = new WorkspaceRolePermission();
                permission.setTenantId(tenantId);
                permission.setRoleId(role.getId());
                permission.setPermissionKey(permissionKey);
                permissionMapper.insert(permission);
            }
            role.setPermissionsInitialized(true);
            roleMapper.updateById(role);
        }
        return role;
    }
}
