package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.entity.TenantUser;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.enums.PlatformRole;
import com.rayflow.server.model.enums.TenantRole;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

@Service
@RequiredArgsConstructor
public class TenantAccessService {

    public static final String TENANT_HEADER = "X-Tenant-Slug";
    private static final String LOCKED_TENANT_MESSAGE = "当前工作空间已锁定，禁止人工写入或变更操作";

    private final UserService userService;
    private final TenantService tenantService;
    private final TenantUserService tenantUserService;

    public User requireCurrentUser() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication == null || !authentication.isAuthenticated()) {
            throw new BusinessException(ResultCode.UNAUTHORIZED);
        }
        User user = userService.findActiveByUsername(authentication.getName());
        if (user == null) {
            throw new BusinessException(ResultCode.UNAUTHORIZED);
        }
        return user;
    }

    public void requirePlatformAdmin() {
        User user = requireCurrentUser();
        if (!PlatformRole.SUPER_ADMIN.equalsIgnoreCase(user.getRole())) {
            throw new BusinessException(ResultCode.FORBIDDEN.getCode(), "仅超级管理员可执行当前操作");
        }
    }

    public Tenant requireCurrentTenant() {
        User user = requireCurrentUser();
        HttpServletRequest request = ((ServletRequestAttributes) RequestContextHolder.currentRequestAttributes()).getRequest();
        return tenantService.resolveTenantForUser(user.getId(), request.getHeader(TENANT_HEADER));
    }

    public Long requireCurrentTenantId() {
        return requireCurrentTenant().getId();
    }

    public void rejectLockedTenantMutation(HttpServletRequest request) {
        // Console mutations use the session workspace. Open API automation authenticates
        // independently in OpenApiService and derives its workspace from the API key.
        // Never require a browser session or X-Tenant-Slug for that execution path.
        if (isSafeMethod(request.getMethod()) || isPlatformApi(request) || isAuthApi(request)
                || normalizedPath(request).startsWith("/api/open/v1/")) {
            return;
        }
        Tenant tenant = requireCurrentTenant();
        if (Boolean.TRUE.equals(tenant.getLocked())) {
            throw new BusinessException(ResultCode.FORBIDDEN.getCode(), LOCKED_TENANT_MESSAGE);
        }
    }

    /**
     * 校验当前登录用户是否可以访问指定工作空间。
     *
     * 该方法不依赖 X-Tenant-Slug，适用于浏览器直接打开的新页面或其静态资源请求。
     */
    public void requireTenantAccess(Long tenantId) {
        User user = requireCurrentUser();
        if (PlatformRole.SUPER_ADMIN.equalsIgnoreCase(user.getRole())) {
            return;
        }
        tenantUserService.getRequiredMembership(tenantId, user.getId());
    }

    public void requireCurrentTenantAdmin() {
        User user = requireCurrentUser();
        if (PlatformRole.SUPER_ADMIN.equalsIgnoreCase(user.getRole())) {
            return;
        }
        Tenant tenant = requireCurrentTenant();
        TenantUser membership = tenantUserService.getRequiredMembership(tenant.getId(), user.getId());
        if (!TenantRole.ADMIN.equalsIgnoreCase(membership.getTenantRole())) {
            throw new BusinessException(ResultCode.FORBIDDEN.getCode(), "仅当前租户管理员可执行当前操作");
        }
    }

    private static boolean isSafeMethod(String method) {
        return "GET".equalsIgnoreCase(method)
                || "HEAD".equalsIgnoreCase(method)
                || "OPTIONS".equalsIgnoreCase(method)
                || "TRACE".equalsIgnoreCase(method);
    }

    private static boolean isPlatformApi(HttpServletRequest request) {
        return normalizedPath(request).startsWith("/api/platform/");
    }

    private static boolean isAuthApi(HttpServletRequest request) {
        return normalizedPath(request).startsWith("/api/auth/");
    }

    private static String normalizedPath(HttpServletRequest request) {
        String path = request.getRequestURI();
        String contextPath = request.getContextPath();
        if (contextPath != null && !contextPath.isBlank() && path.startsWith(contextPath)) {
            path = path.substring(contextPath.length());
        }
        return path;
    }
}
