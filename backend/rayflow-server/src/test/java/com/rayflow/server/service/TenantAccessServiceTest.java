package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.entity.User;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class TenantAccessServiceTest {

    private final UserService userService = mock(UserService.class);
    private final TenantService tenantService = mock(TenantService.class);
    private final TenantUserService tenantUserService = mock(TenantUserService.class);
    private final TenantAccessService tenantAccessService = new TenantAccessService(userService, tenantService, tenantUserService);

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
        RequestContextHolder.resetRequestAttributes();
    }

    @Test
    void doesNotCheckLockedTenantForSafeRequests() {
        MockHttpServletRequest request = request("GET", "/api/jobs");

        tenantAccessService.rejectLockedTenantMutation(request);

        verify(tenantService, never()).resolveTenantForUser(org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.any());
    }

    @Test
    void doesNotCheckLockedTenantForPlatformRequests() {
        MockHttpServletRequest request = request("PUT", "/api/platform/tenants/1");

        tenantAccessService.rejectLockedTenantMutation(request);

        verify(tenantService, never()).resolveTenantForUser(org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.any());
    }

    @Test
    void rejectsMutationWhenCurrentTenantIsLocked() {
        MockHttpServletRequest request = authenticatedTenantRequest(true);

        assertThrows(BusinessException.class, () -> tenantAccessService.rejectLockedTenantMutation(request));
    }

    @Test
    void rejectsManualSchedulerRunWhenCurrentTenantIsLocked() {
        MockHttpServletRequest request = authenticatedTenantRequest(
                true,
                "/api/scheduler/workflows/1:run");

        assertThrows(BusinessException.class, () -> tenantAccessService.rejectLockedTenantMutation(request));
    }

    @Test
    void allowsMutationWhenCurrentTenantIsUnlocked() {
        MockHttpServletRequest request = authenticatedTenantRequest(false);

        tenantAccessService.rejectLockedTenantMutation(request);
    }

    @ParameterizedTest
    @ValueSource(strings = {"/api/open/v1/jobs/1:start", "/api/open/v1/jobs/1:cancel"})
    void openApiAutomationDoesNotRequireBrowserIdentity(String path) {
        tenantAccessService.rejectLockedTenantMutation(request("POST", path));

        verifyNoInteractions(userService, tenantService, tenantUserService);
    }

    @Test
    void openApiExemptionSupportsServletContextPath() {
        MockHttpServletRequest request = request("POST", "/rayflow/api/open/v1/jobs/1:start");
        request.setContextPath("/rayflow");

        tenantAccessService.rejectLockedTenantMutation(request);

        verifyNoInteractions(userService, tenantService, tenantUserService);
    }

    @ParameterizedTest
    @ValueSource(strings = {"/api/jobs/1:start", "/api/jobs/1:cancel",
            "/api/open-api/config", "/api/open/v10/jobs/1:start"})
    void openApiExemptionDoesNotUnlockConsoleOrSimilarPaths(String path) {
        MockHttpServletRequest request = authenticatedTenantRequest(true, path);
        request.addHeader("X-RayFlow-API-Key", "untrusted-header");

        assertThrows(BusinessException.class, () -> tenantAccessService.rejectLockedTenantMutation(request));
    }

    private MockHttpServletRequest authenticatedTenantRequest(boolean locked) {
        return authenticatedTenantRequest(locked, "/api/jobs");
    }

    private MockHttpServletRequest authenticatedTenantRequest(boolean locked, String path) {
        MockHttpServletRequest request = request("POST", path);
        request.addHeader(TenantAccessService.TENANT_HEADER, "prod");
        User user = new User();
        user.setId(7L);
        user.setUsername("operator");
        when(userService.findActiveByUsername("operator")).thenReturn(user);
        Tenant tenant = new Tenant();
        tenant.setId(11L);
        tenant.setTenantSlug("prod");
        tenant.setLocked(locked);
        when(tenantService.resolveTenantForUser(7L, "prod")).thenReturn(tenant);
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken("operator", null, List.of()));
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        return request;
    }

    private static MockHttpServletRequest request(String method, String path) {
        MockHttpServletRequest request = new MockHttpServletRequest(method, path);
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        return request;
    }
}
