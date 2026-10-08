package com.rayflow.server.config;

import com.rayflow.server.config.properties.RayflowDefaultTenantProperties;
import com.rayflow.server.mapper.TenantUserMapper;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.enums.PlatformRole;
import com.rayflow.server.model.enums.ResourceStatus;
import com.rayflow.server.model.enums.TenantRole;
import com.rayflow.server.service.TenantService;
import com.rayflow.server.service.UserService;
import com.rayflow.server.service.WorkspaceRoleProvisioner;
import com.rayflow.server.service.WorkspaceRoleAssignmentService;
import com.rayflow.server.security.WorkspaceRoleDefaults;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Slf4j
@Component
@Order(20)
@RequiredArgsConstructor
public class BootstrapTenantInitializer implements ApplicationRunner {
    private final TenantService tenantService;
    private final TenantUserMapper tenantUserMapper;
    private final UserService userService;
    private final RayflowDefaultTenantProperties defaultTenantProperties;
    private final WorkspaceRoleProvisioner workspaceRoleProvisioner;
    private final WorkspaceRoleAssignmentService workspaceRoleAssignmentService;

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        if (tenantService.getBaseMapper().existsBootstrapDefaultTenant()) {
            return;
        }
        Tenant tenant = new Tenant();
        tenant.setTenantName("默认");
        tenant.setTenantSlug("default");
        tenant.setStatus(ResourceStatus.ACTIVE.value());
        tenant.setLocked(false);
        tenant.setDescription("系统初始化默认工作空间");
        TenantService.applyInitialDefaults(tenant);
        tenantService.save(tenant);
        workspaceRoleProvisioner.ensureDefaults(tenant.getId());
        log.info("Bootstrap default tenant created");
        String defaultTenantAdminUsername = defaultTenantProperties.admin().username();
        if (defaultTenantAdminUsername == null || defaultTenantAdminUsername.isBlank()) {
            return;
        }
        User admin = userService.findByUsername(defaultTenantAdminUsername.trim());
        if (admin != null && !isPlatformSuperAdmin(admin)) {
            tenantUserMapper.insertBootstrapMembershipIfAbsent(tenant.getId(), admin.getId(), TenantRole.ADMIN);
            workspaceRoleAssignmentService.assignSystemRole(tenant.getId(), admin.getId(), WorkspaceRoleDefaults.ADMIN);
        }
    }

    private static boolean isPlatformSuperAdmin(User user) {
        return PlatformRole.SUPER_ADMIN.equalsIgnoreCase(user.getRole());
    }
}
