package com.rayflow.server.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.service.AuditLogService;
import com.rayflow.server.service.AuditLogRequestDetails;
import io.swagger.v3.oas.annotations.Operation;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.method.HandlerMethod;

import java.util.concurrent.atomic.AtomicReference;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.mockito.ArgumentMatchers.eq;

class AuditLogInterceptorTest {
    private final AuditLogService auditLogService = mock(AuditLogService.class);
    private final AuditLogRequestDetails requestDetails = new AuditLogRequestDetails(new ObjectMapper());
    private final AuditLogInterceptor interceptor = new AuditLogInterceptor(auditLogService, requestDetails);
    private final HandlerMethod handler = handler();

    @ParameterizedTest
    @ValueSource(strings = {"POST", "PUT", "PATCH", "DELETE"})
    void recordsMutationAndResponseOutcome(String method) {
        var actor = new AuditLogService.ActorContext(7L, 42L, "Admin");
        when(auditLogService.captureActor(org.mockito.ArgumentMatchers.any())).thenReturn(actor);
        HttpServletRequest request = mock(HttpServletRequest.class);
        HttpServletResponse response = mock(HttpServletResponse.class);
        AtomicReference<Object> requestAttribute = new AtomicReference<>();
        when(request.getMethod()).thenReturn(method);
        when(request.getRequestURI()).thenReturn("/api/jobs/15:publish");
        when(request.getContextPath()).thenReturn("");
        when(request.getRemoteAddr()).thenReturn("10.0.0.5");
        when(request.getHeader("User-Agent")).thenReturn("Test Browser");
        doAnswer(invocation -> { requestAttribute.set(invocation.getArgument(1)); return null; })
                .when(request).setAttribute(anyString(), any());
        when(request.getAttribute(anyString())).thenAnswer(invocation -> requestAttribute.get());
        when(response.getStatus()).thenReturn(409);

        interceptor.preHandle(request, response, handler);
        interceptor.afterCompletion(request, response, handler, null);

        verify(auditLogService).recordRequest(eq(actor), eq("发布作业"), eq(method), eq("/api/jobs/15:publish"),
                eq("10.0.0.5"), eq("Test Browser"), eq(409), any(AuditLogRequestDetails.Summary.class), eq(null));
    }

    @Test
    void skipsReadRequests() {
        HttpServletRequest request = mock(HttpServletRequest.class);
        HttpServletResponse response = mock(HttpServletResponse.class);
        when(request.getMethod()).thenReturn("GET");
        when(request.getRequestURI()).thenReturn("/api/jobs");
        when(request.getContextPath()).thenReturn("");

        interceptor.preHandle(request, response, handler);
        interceptor.afterCompletion(request, response, handler, null);

        verify(auditLogService, never()).captureActor(org.mockito.ArgumentMatchers.any());
    }

    private static HandlerMethod handler() {
        try {
            return new HandlerMethod(new TestController(), TestController.class.getMethod("publish"));
        } catch (NoSuchMethodException e) {
            throw new IllegalStateException(e);
        }
    }

    static class TestController {
        @PostMapping
        @Operation(summary = "发布作业")
        public void publish() {
        }
    }
}
