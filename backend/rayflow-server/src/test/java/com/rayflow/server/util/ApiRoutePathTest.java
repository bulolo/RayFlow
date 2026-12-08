package com.rayflow.server.util;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.servlet.HandlerMapping;

import static org.junit.jupiter.api.Assertions.assertEquals;

class ApiRoutePathTest {
    @ParameterizedTest
    @CsvSource({
            "/api/jobs:validate-import,validate-import",
            "/api/jobs/{id}:start-async,start-async",
            "/api/data-sources/{id}:check,check",
            "/api/jobs/{id}/versions/{versionId}:retry-image-build,retry-image-build",
            "/api/scheduler/workflows/{id}/export,''",
            "/api/resources/object-storage/objects/preview,''"
    })
    void resolvesOnlyResourceActionsAtTheEndOfTheRoute(String route, String action) {
        assertEquals(action, ApiRoutePath.action(route));
    }

    @Test
    void usesMvcTemplateWithoutTreatingAResourceNameAsAnAction() {
        var request = new MockHttpServletRequest("PUT", "/rayflow/api/kafka/clusters/2/topics/name:deploy");
        request.setContextPath("/rayflow");
        request.setAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE, "/api/kafka/clusters/{id}/topics/{topicName}");

        assertEquals("/api/kafka/clusters/2/topics/name:deploy", ApiRoutePath.requestPath(request));
        assertEquals("", ApiRoutePath.action(ApiRoutePath.routePattern(request)));
        assertEquals("5", ApiRoutePath.resourceSegment("5:check"));
    }
}
