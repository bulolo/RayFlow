package com.rayflow.server.security;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.service.TenantAccessService;
import com.rayflow.server.service.EditionService;
import com.rayflow.server.service.WorkspacePermissionService;
import com.rayflow.server.service.JobService;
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

    private static final Set<String> PATH_OPERATIONS = Set.of(
            "copy", "export", "import", "transfer", "publish", "rollback", "schedule", "debug", "retry",
            "retryimagebuild", "startasync", "recoverruntime", "run", "start", "forcecancel", "cancel", "stop",
            "triggersavepoint", "savepoint", "validate", "check", "test", "deploy", "uninstall", "pause",
            "resume", "restart", "preview", "query", "ddl", "upload", "password", "role", "assign",
            "manage", "migrate", "topic");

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

        String path = normalizedPath(request);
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
                || ("POST".equalsIgnoreCase(request.getMethod())
                && ("/api/jobs".equals(path) || path.startsWith("/api/jobs:export")
                || path.startsWith("/api/jobs:import")))) {
            // These handlers authorize each requested job type and filter collections themselves.
            return;
        }
        workspacePermissionService.requirePermissionForAllJobTypes(action);
    }

    private String resolvePermissionKey(String requirement, HttpServletRequest request) {
        if (requirement.contains(":")) {
            return requirement;
        }
        String path = normalizedPath(request).toLowerCase();
        String operation = operationIn(path);
        if ("flink-runtime".equals(requirement) && path.contains("/gateway")) {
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
            case "export", "import", "transfer" -> "transfer";
            case "publish", "retryimagebuild" -> "publish";
            case "rollback" -> "rollback";
            case "schedule" -> "schedule";
            case "run", "start", "startasync", "debug", "retry", "recoverruntime" -> "run";
            case "stop", "cancel", "forcecancel" -> "stop";
            case "savepoint", "triggersavepoint" -> "savepoint";
            case "check", "test", "validate" -> "test";
            case "deploy", "drop" -> "deploy";
            case "uninstall", "pause", "resume", "restart", "operate" -> "operate";
            case "query", "preview" -> "query";
            case "ddl", "execute" -> "execute";
            case "session" -> "session";
            case "gateway" -> "gateway";
            case "upload" -> "upload";
            case "password" -> "password";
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

    private String operationIn(String path) {
        int colon = path.lastIndexOf(':');
        if (colon >= 0 && colon + 1 < path.length()) {
            return path.substring(colon + 1).replaceAll("[^a-z].*$", "");
        }
        if (path.contains("/topic-config")) return "topic-config";
        for (String segment : path.split("/")) {
            String normalizedSegment = segment.replaceAll("[^a-z]", "");
            if (PATH_OPERATIONS.contains(normalizedSegment)) return normalizedSegment;
        }
        return "";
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

    private String normalizedPath(HttpServletRequest request) {
        String path = request.getRequestURI();
        String contextPath = request.getContextPath();
        if (contextPath != null && !contextPath.isBlank() && path.startsWith(contextPath)) {
            path = path.substring(contextPath.length());
        }
        return path;
    }

    private boolean hasAnnotation(HandlerMethod handlerMethod, Class<? extends Annotation> annotationType) {
        return handlerMethod.hasMethodAnnotation(annotationType)
                || handlerMethod.getBeanType().isAnnotationPresent(annotationType);
    }
}
