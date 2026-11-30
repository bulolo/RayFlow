package com.rayflow.server.controller;

import com.rayflow.server.exception.GlobalExceptionHandler;
import com.rayflow.server.mapper.WorkspaceRolePermissionMapper;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.security.AuthorizationInterceptor;
import com.rayflow.server.service.EditionService;
import com.rayflow.server.service.JobService;
import com.rayflow.server.service.NotificationRecordService;
import com.rayflow.server.service.TenantAccessService;
import com.rayflow.server.service.TenantService;
import com.rayflow.server.service.TenantUserService;
import com.rayflow.server.service.UserService;
import com.rayflow.server.service.WorkspacePermissionService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.List;

import static org.hamcrest.Matchers.containsString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.http.MediaType.TEXT_EVENT_STREAM;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class NotificationStreamWorkspaceTest {
    private static final String STREAM_PATH = "/api/notifications/stream";

    private final UserService users = mock(UserService.class);
    private final TenantService tenants = mock(TenantService.class);
    private final TenantUserService memberships = mock(TenantUserService.class);
    private final WorkspaceRolePermissionMapper permissionMapper = mock(WorkspaceRolePermissionMapper.class);
    private final TenantAccessService access = new TenantAccessService(users, tenants);
    private final MockMvc mvc = MockMvcBuilders
            .standaloneSetup(new NotificationRecordController(new NotificationRecordService(access, 600_000L)))
            .setControllerAdvice(new GlobalExceptionHandler())
            .addInterceptors(new AuthorizationInterceptor(access, mock(EditionService.class),
                    new WorkspacePermissionService(permissionMapper, access, memberships), mock(JobService.class)))
            .build();

    @BeforeEach
    void authenticateWorkspaceMember() {
        User user = new User();
        user.setId(7L);
        when(users.findActiveByUsername("member")).thenReturn(user);
        SecurityContextHolder.getContext().setAuthentication(
                UsernamePasswordAuthenticationToken.authenticated("member", null, List.of()));
    }

    @AfterEach
    void clearAuthentication() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void authorizesAndSubscribesToTheRequestedWorkspace() throws Exception {
        Tenant requested = tenant(42L);
        when(tenants.resolveTenantForUser(7L, "beta")).thenReturn(requested);
        when(permissionMapper.selectEffectivePermissionKeys(42L, 7L)).thenReturn(List.of("alert:read"));

        mvc.perform(get(STREAM_PATH).param("tenantSlug", "beta").accept(TEXT_EVENT_STREAM))
                .andExpect(status().isOk())
                .andExpect(request().asyncStarted())
                .andExpect(content().string(containsString("\"tenantId\":42")));

        verify(tenants).resolveTenantForUser(7L, "beta");
        verifyNoMoreInteractions(tenants);
    }

    @Test
    void workspaceHeaderCannotGrantAccessToADifferentRequestedWorkspace() throws Exception {
        when(tenants.resolveTenantForUser(7L, "beta")).thenReturn(tenant(42L));

        mvc.perform(get(STREAM_PATH).param("tenantSlug", "beta")
                        .header(TenantAccessService.TENANT_HEADER, "alpha").accept(TEXT_EVENT_STREAM))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(403))
                .andExpect(request().asyncNotStarted());

        verify(permissionMapper).selectEffectivePermissionKeys(42L, 7L);
        verify(tenants).resolveTenantForUser(7L, "beta");
        verifyNoMoreInteractions(tenants);
    }

    @Test
    void fallsBackToTheWorkspaceHeaderWhenTheStreamHasNoSelector() throws Exception {
        when(tenants.resolveTenantForUser(7L, "alpha")).thenReturn(tenant(10L));
        when(permissionMapper.selectEffectivePermissionKeys(10L, 7L)).thenReturn(List.of("alert:read"));

        mvc.perform(get(STREAM_PATH).header(TenantAccessService.TENANT_HEADER, "alpha").accept(TEXT_EVENT_STREAM))
                .andExpect(status().isOk())
                .andExpect(request().asyncStarted())
                .andExpect(content().string(containsString("\"tenantId\":10")));
    }

    @Test
    void ordinaryNotificationRequestsStillAuthorizeTheWorkspaceHeader() throws Exception {
        when(tenants.resolveTenantForUser(7L, "alpha")).thenReturn(tenant(10L));

        mvc.perform(get("/api/notifications").param("tenantSlug", "beta")
                        .header(TenantAccessService.TENANT_HEADER, "alpha"))
                .andExpect(status().isForbidden());

        verify(permissionMapper).selectEffectivePermissionKeys(10L, 7L);
        verify(tenants).resolveTenantForUser(7L, "alpha");
        verifyNoMoreInteractions(tenants);
    }

    private static Tenant tenant(Long id) {
        Tenant tenant = new Tenant();
        tenant.setId(id);
        return tenant;
    }
}
