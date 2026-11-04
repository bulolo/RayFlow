package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.util.ContentCachingRequestWrapper;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class AuditLogRequestDetailsTest {
    private final AuditLogRequestDetails details = new AuditLogRequestDetails(new ObjectMapper());

    @Test
    void capturesUsefulFieldsAndRedactsSensitiveAndLargeValues() throws Exception {
        String json = "{\"jobName\":\"daily-sales\",\"password\":\"plain-secret\","
                + "\"sql\":\"select confidential data\",\"redisUrl\":\"redis://user:pass@host/0\","
                + "\"variableValue\":\"env-secret\",\"config\":{\"apiKey\":\"api-secret\","
                + "\"key\":\"generic-secret\",\"parallelism\":4}}";
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRequestURI("/api/jobs");
        request.setMethod("POST");
        request.setContentType("application/json");
        request.setContent(json.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        request.addParameter("keyword", "daily");
        request.addParameter("accessToken", "query-secret");
        ContentCachingRequestWrapper wrapper = new ContentCachingRequestWrapper(request, 16 * 1024);
        wrapper.getInputStream().readAllBytes();

        AuditLogRequestDetails.Summary summary = details.summarize(wrapper);

        assertTrue(summary.parameters().contains("daily-sales"));
        assertTrue(summary.parameters().contains("parallelism"));
        assertTrue(summary.parameters().contains("[已脱敏]"));
        assertTrue(summary.parameters().contains("[内容未记录]"));
        assertFalse(summary.parameters().contains("plain-secret"));
        assertFalse(summary.parameters().contains("api-secret"));
        assertFalse(summary.parameters().contains("generic-secret"));
        assertFalse(summary.parameters().contains("env-secret"));
        assertFalse(summary.parameters().contains("user:pass"));
        assertFalse(summary.parameters().contains("query-secret"));
        assertFalse(summary.parameters().contains("confidential data"));
        assertEquals("Flink 作业", summary.resourceType());
        assertEquals("daily-sales", summary.resourceName());
    }
}
