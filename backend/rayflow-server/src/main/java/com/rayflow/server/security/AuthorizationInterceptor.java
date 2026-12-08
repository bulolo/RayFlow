package com.rayflow.server.security;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.service.TenantAccessService;
import com.rayflow.server.service.EditionService;
import com.rayflow.server.service.WorkspacePermissionService;
import com.rayflow.server.service.JobService;
import com.rayflow.server.util.ApiRoutePath;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.HandlerMapping;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.lang.annotation.Annotation;
import java.util.Map;
import java.util.Set;

@Component
@RequiredArgsConstructor
public class AuthorizationInterceptor implements HandlerInterceptor {

    private static final Set<String> JOB_BODY_AUTHORIZED_POSTS = Set.of(
            "/api/jobs", "/api/jobs:export", "/api/jobs:import", "/api/jobs:validate-import");

    private final TenantAccessService tenantAccessService;
    private final EditionService editionService;
    private final WorkspacePermissionService workspacePermissionService;
    private final JobService jobService;

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        if ("OPTIONS".equalsIgnoreCase(request.getMethod())) {
            return true;
        }
        if (!(handler instanceof HandlerMethod handlerMethod)) {
            return true;
        }
        RequireWorkspacePermission requirement = handlerMethod.getMethodAnnotation(RequireWorkspacePermission.class);
        if (requirement == null) {
            requirement = handlerMethod.getBeanType().getAnnotation(RequireWorkspacePermission.class);
        }
        if (requirement != null && !requirement.tenantSlugParameter().isEmpty()) {
            tenantAccessService.selectCurrentTenant(request, requirement.tenantSlugParameter());
        }
        tenantAccessService.rejectLockedTenantMutation(request);
        boolean platformAdminRequired = hasAnnotation(handlerMethod, RequirePlatformAdmin.class);
        if (platformAdminRequired) {
            tenantAccessService.requirePlatformAdmin();
        }
        RequireLicenseFeature licenseFeature = handlerMethod.getMethodAnnotation(RequireLicenseFeature.class);
        if (licenseFeature == null) {
            licenseFeature = handlerMethod.getBeanType().getAnnotation(RequireLicenseFeature.class);
        }
        if (licenseFeature != null) {
            editionService.requireFeature(licenseFeature.value());
        }

        String path = ApiRoutePath.requestPath(request);
        if (isPublicPlatformSettingsRead(request, path)) {
            return true;
        }
        if (platformAdminRequired
                || isWorkspacePermissionEndpoint(path) || isUnrestrictedAuthenticatedEndpoint(path)) {
            return true;
        }

        if (requirement != null) {
            if (requirement.resourceWorkspace()) {
                return true;
            } else if ("job".equals(requirement.value())) {
                authorizeJobEndpoint(request, path);
            } else {
                workspacePermissionService.requirePermission(resolvePermissionKey(requirement.value(), request));
            }
        } else if (path.startsWith("/api/platform/")) {
            tenantAccessService.requirePlatformAdmin();
        } else if (path.startsWith("/api/")) {
            // Unmapped tenant APIs stay restricted to members assigned the Admin system role.
            workspacePermissionService.requireWorkspaceAdminForUnmappedEndpoint();
        }

        return true;
    }

    private void authorizeJobEndpoint(HttpServletRequest request, String path) {
        String action = resolvePermissionKey("flink-job", request).substring("flink-job:".length());
        if (path.startsWith("/api/jobs/")
                && request.getAttribute(HandlerMapping.URI_TEMPLATE_VARIABLES_ATTRIBUTE) instanceof Map<?, ?> variables
                && variables.get("id") instanceof String id) {
            long jobId;
            try {
                jobId = Long.parseLong(id);
            } catch (NumberFormatException e) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "请求参数类型不正确：id");
            }
            var job = jobService.getRequired(jobId);
            workspacePermissionService.requireJobPermission(job.getJobType(), action);
            return;
        }
        if (("GET".equalsIgnoreCase(request.getMethod())
                && ("/api/jobs".equals(path) || "/api/jobs/summaries".equals(path)))
                || ("POST".equalsIgnoreCase(request.getMethod()) && JOB_BODY_AUTHORIZED_POSTS.contains(path))) {
            // These handlers authorize each requested job type and filter collections themselves.
            return;
        }
        workspacePermissionService.requirePermissionForAllJobTypes(action);
    }

    private String resolvePermissionKey(String requirement, HttpServletRequest request) {
        if (requirement.contains(":")) {
            return requirement;
        }
        String route = ApiRoutePath.routePattern(request);
        String operation = ApiRoutePath.action(route);
        if ("flink-runtime".equals(requirement) && route.contains("/gateway")) {
            return requirement + ":gateway";
        }
        if ("flink-runtime".equals(requirement) && ("start".equals(operation) || "stop".equals(operation))) {
            return requirement + ":session";
        }
        if ("flink-job".equals(requirement) && "preview".equals(operation)) {
            return requirement + ":run";
        }
        String action = switch (operation) {
            case "copy" -> "copy";
            case "move" -> "update";
            case "export", "import", "transfer", "preview-import", "validate-import" -> "transfer";
            case "publish", "retry-image-build" -> "publish";
            case "rollback" -> "rollback";
            case "schedule" -> "schedule";
            case "run", "start", "start-async", "debug", "retry", "recover-runtime" -> "run";
            case "stop", "cancel", "force-cancel" -> "stop";
            case "savepoint", "trigger-savepoint" -> "savepoint";
            case "check", "test", "validate" -> "test";
            case "deploy", "drop" -> "deploy";
            case "uninstall", "pause", "resume", "restart", "operate" -> "operate";
            case "query", "preview" -> "query";
            case "ddl", "execute", "execute-ddl" -> "execute";
            case "session" -> "session";
            case "gateway" -> "gateway";
            case "upload" -> "upload";
            case "password", "reset-password" -> "password";
            case "role" -> "role";
            case "assign" -> "assign";
            case "manage" -> "manage";
            case "migrate" -> "migrate";
            case "topic-config" -> "topic-config";
            case "topic" -> "topic";
            default -> switch (request.getMethod().toUpperCase()) {
            case "GET", "HEAD" -> "read";
            case "POST" -> "create";
            case "PUT", "PATCH" -> "update";
            case "DELETE" -> "delete";
            default -> "read";
            };
        };
        if (!WorkspacePermissionCatalog.contains(requirement + ":" + action)) {
            // Some modules model write operations with a dedicated action instead of CRUD.
            if ("POST".equalsIgnoreCase(request.getMethod())) {
                return requirement + ":update";
            }
        }
        return requirement + ":" + action;
    }

    private boolean isWorkspacePermissionEndpoint(String path) {
        return "/api/workspace/permissions/current".equals(path);
    }

    private boolean isUnrestrictedAuthenticatedEndpoint(String path) {
        return "/api/health".equals(path)
                || path.startsWith("/api/auth/")
                || "/api/tenants/my".equals(path)
                || path.startsWith("/api/open/v1/");
    }

    private boolean isPublicPlatformSettingsRead(HttpServletRequest request, String path) {
        return "GET".equalsIgnoreCase(request.getMethod())
                && "/api/platform/settings".equals(path);
    }

    private boolean hasAnnotation(HandlerMethod handlerMethod, Class<? extends Annotation> annotationType) {
        return handlerMethod.hasMethodAnnotation(annotationType)
                || handlerMethod.getBeanType().isAnnotationPresent(annotationType);
    }
}
