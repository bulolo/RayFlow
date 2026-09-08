package com.rayflow.server.config;

import com.rayflow.server.config.properties.RayflowDefaultTenantProperties;
import com.rayflow.server.mapper.TenantMapper;
import com.rayflow.server.mapper.TenantUserMapper;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.service.TenantService;
import com.rayflow.server.service.UserService;
import org.junit.jupiter.api.Test;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class BootstrapTenantInitializerTest {
    private final TenantService tenants = mock(TenantService.class);
    private final TenantMapper tenantMapper = mock(TenantMapper.class);
    private final TenantUserMapper memberships = mock(TenantUserMapper.class);
    private final UserService users = mock(UserService.class);
    private final BootstrapTenantInitializer initializer = new BootstrapTenantInitializer(
            tenants, memberships, users,
            new RayflowDefaultTenantProperties(new RayflowDefaultTenantProperties.Admin(" admin ", null)));

    @Test
    void existingOrDeletedWorkspaceIsUntouchedOnRepeatedStartup() {
        when(tenants.getBaseMapper()).thenReturn(tenantMapper);
        when(tenantMapper.existsBootstrapDefaultTenant()).thenReturn(true);
        initializer.run(null);
        initializer.run(null);
        verify(tenants, never()).save(any(Tenant.class));
        verify(tenants, never()).updateById(any(Tenant.class));
        verifyNoInteractions(users, memberships);
    }

    @Test
    void firstCreationOnlyBindsConfiguredAdministrator() {
        when(tenants.getBaseMapper()).thenReturn(tenantMapper);
        when(tenantMapper.existsBootstrapDefaultTenant()).thenReturn(false, true);
        when(tenants.save(any(Tenant.class))).thenAnswer(invocation -> {
            invocation.<Tenant>getArgument(0).setId(1L);
            return true;
        });
        User admin = new User();
        admin.setId(2L);
        admin.setRole("USER");
        when(users.findByUsername("admin")).thenReturn(admin);
        initializer.run(null);
        initializer.run(null);
        verify(tenants).save(any(Tenant.class));
        verify(memberships).insertBootstrapMembershipIfAbsent(1L, 2L, "ADMIN");
        verify(users, never()).list();
        verifyNoMoreInteractions(memberships);
    }

    @Test
    void superAdministratorIsNotAssignedWorkspaceMembership() {
        when(tenants.getBaseMapper()).thenReturn(tenantMapper);
        User admin = new User();
        admin.setRole("SUPER_ADMIN");
        when(users.findByUsername("admin")).thenReturn(admin);
        initializer.run(null);
        verifyNoInteractions(memberships);
    }
}
