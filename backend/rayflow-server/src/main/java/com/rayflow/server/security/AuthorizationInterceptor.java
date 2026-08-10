package com.rayflow.server.security;

import com.rayflow.server.service.TenantAccessService;
import com.rayflow.server.service.EditionService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.lang.annotation.Annotation;

@Component
@RequiredArgsConstructor
public class AuthorizationInterceptor implements HandlerInterceptor {

    private final TenantAccessService tenantAccessService;
    private final EditionService editionService;

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        if (!(handler instanceof HandlerMethod handlerMethod)) {
            return true;
        }
        tenantAccessService.rejectLockedTenantMutation(request);
        if (hasAnnotation(handlerMethod, RequirePlatformAdmin.class)) {
            tenantAccessService.requirePlatformAdmin();
        }
        if (hasAnnotation(handlerMethod, RequireTenantAdmin.class)) {
            tenantAccessService.requireCurrentTenantAdmin();
        }
        RequireLicenseFeature licenseFeature = handlerMethod.getMethodAnnotation(RequireLicenseFeature.class);
        if (licenseFeature == null) {
            licenseFeature = handlerMethod.getBeanType().getAnnotation(RequireLicenseFeature.class);
        }
        if (licenseFeature != null) {
            editionService.requireFeature(licenseFeature.value());
        }
        return true;
    }

    private boolean hasAnnotation(HandlerMethod handlerMethod, Class<? extends Annotation> annotationType) {
        return handlerMethod.hasMethodAnnotation(annotationType)
                || handlerMethod.getBeanType().isAnnotationPresent(annotationType);
    }
}
