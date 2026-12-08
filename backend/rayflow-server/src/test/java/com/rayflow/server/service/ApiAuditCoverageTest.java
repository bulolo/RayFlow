package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import io.swagger.v3.oas.annotations.Operation;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.ClassPathScanningCandidateComponentProvider;
import org.springframework.core.annotation.AnnotatedElementUtils;
import org.springframework.core.type.filter.AnnotationTypeFilter;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.HandlerMapping;

import java.util.Arrays;
import java.util.HashMap;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ApiAuditCoverageTest {
    private static final Set<RequestMethod> WRITES = Set.of(
            RequestMethod.POST, RequestMethod.PUT, RequestMethod.PATCH, RequestMethod.DELETE);

    @Test
    void publicWriteOperationsHaveStableNamesAndWorkspaceAuditTypes() throws Exception {
        var scanner = new ClassPathScanningCandidateComponentProvider(false);
        scanner.addIncludeFilter(new AnnotationTypeFilter(RestController.class));
        var details = new AuditLogRequestDetails(new ObjectMapper());
        var operations = new HashMap<String, String>();
        for (var candidate : scanner.findCandidateComponents("com.rayflow.server.controller")) {
            var type = Class.forName(candidate.getBeanClassName(), false, getClass().getClassLoader());
            var root = AnnotatedElementUtils.findMergedAnnotation(type, RequestMapping.class);
            for (var method : type.getDeclaredMethods()) {
                var mapping = AnnotatedElementUtils.findMergedAnnotation(method, RequestMapping.class);
                if (mapping == null) continue;
                boolean write = Arrays.stream(mapping.method()).anyMatch(WRITES::contains);

                boolean documented = false;
                for (String prefix : paths(root)) {
                    for (String suffix : paths(mapping)) {
                        String route = prefix + suffix;
                        if (!route.startsWith("/api/")) continue;
                        if (route.indexOf(':') >= 0) {
                            assertTrue(route.matches(".*:[a-z][a-z0-9]*(-[a-z0-9]+)*$"), route);
                            assertEquals(Set.of(RequestMethod.POST), Set.of(mapping.method()), route);
                        }
                        if (!write) continue;
                        if (!documented) {
                            var operation = method.getAnnotation(Operation.class);
                            assertNotNull(operation, route);
                            assertFalse(operation.summary().isBlank(), route);
                            assertFalse(operation.operationId().isBlank(), route);
                            assertNull(operations.putIfAbsent(operation.operationId(), route), operation.operationId());
                            documented = true;
                        }
                        if (route.startsWith("/api/platform/") || route.equals("/api/auth/login")) continue;

                        var request = new MockHttpServletRequest();
                        request.setRequestURI(route.replaceAll("\\{[^}]+}", "42"));
                        request.setAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE, route);
                        var result = details.summarize(request);
                        assertNotNull(result.resourceType(), route);
                        assertFalse("API 资源".equals(result.resourceType()), route);
                    }
                }
            }
        }
        assertFalse(operations.isEmpty());
    }

    private static String[] paths(RequestMapping mapping) {
        return mapping == null || mapping.path().length == 0 ? new String[]{""} : mapping.path();
    }
}
