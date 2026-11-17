package com.rayflow.server.security;

import com.rayflow.server.service.AuditLogService;
import com.rayflow.server.service.AuditLogRequestDetails;
import io.swagger.v3.oas.annotations.Operation;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.Locale;
import java.util.Set;

@Slf4j
@Component
@RequiredArgsConstructor
public class AuditLogInterceptor implements HandlerInterceptor {
    private static final Set<String> MUTATING_METHODS = Set.of("POST", "PUT", "PATCH", "DELETE");

    private final AuditLogService auditLogService;
    private final AuditLogRequestDetails requestDetails;

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        String method = request.getMethod().toUpperCase(Locale.ROOT);
        if (!MUTATING_METHODS.contains(method)
                || !request.getRequestURI().startsWith(request.getContextPath() + "/api/")) {
            return true;
        }
        boolean auditSettingsMutation = request.getRequestURI().equals(
                request.getContextPath() + "/api/audit-logs/settings");
        AuditLogService.ActorContext actor = auditLogService.captureActor(request, auditSettingsMutation);
        if (actor == null) return true;
        String operation = handler instanceof HandlerMethod handlerMethod
                ? operationName(handlerMethod) : method + " " + request.getRequestURI();
        request.setAttribute(AuditLogRequestContext.RECORD_ATTRIBUTE,
                new PendingRecord(actor, operation, method, request.getRequestURI(),
                        request.getRemoteAddr(), request.getHeader("User-Agent")));
        return true;
    }

    @Override
    public void afterCompletion(HttpServletRequest request, HttpServletResponse response,
                                Object handler, Exception exception) {
        Object value = request.getAttribute(AuditLogRequestContext.RECORD_ATTRIBUTE);
        if (!(value instanceof PendingRecord pending)) return;
        AuditLogRequestDetails.Summary details = null;
        try {
            details = requestDetails.summarize(request);
        } catch (RuntimeException e) {
            log.error("AUDIT_LOG_DETAILS_CAPTURE_FAILED tenantId={} method={} path={} exceptionType={}",
                    pending.actor().tenantId(), pending.method(), pending.path(), e.getClass().getSimpleName());
        }
        Object failure = request.getAttribute(AuditLogRequestContext.FAILURE_REASON_ATTRIBUTE);
        String failureReason = failure instanceof String reason ? reason : null;
        if (failureReason == null && exception != null) failureReason = exception.getMessage();
        try {
            auditLogService.recordRequest(pending.actor(), pending.operation(), pending.method(), pending.path(),
                    pending.clientIp(), pending.userAgent(), response.getStatus(), details, failureReason);
        } catch (RuntimeException e) {
            log.error("AUDIT_LOG_PERSIST_FAILED tenantId={} method={} path={} statusCode={} exceptionType={}",
                    pending.actor().tenantId(), pending.method(), pending.path(), response.getStatus(),
                    e.getClass().getSimpleName());
        }
    }

    private static String operationName(HandlerMethod handlerMethod) {
        Operation operation = handlerMethod.getMethodAnnotation(Operation.class);
        if (operation == null || operation.summary().isBlank()) return handlerMethod.getMethod().getName();
        return operation.summary();
    }

    private record PendingRecord(AuditLogService.ActorContext actor, String operation, String method,
                                 String path, String clientIp, String userAgent) {
    }
}
