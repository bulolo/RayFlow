package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.model.entity.AuditLogRecord;
import com.rayflow.server.model.response.audit.AuditLogRecordResponse;
import com.rayflow.server.model.response.audit.AuditLogRecordSummaryResponse;
import com.rayflow.server.security.AuditLogRequestFilter;
import jakarta.servlet.http.HttpServletRequestWrapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.util.ContentCachingRequestWrapper;
import org.springframework.web.servlet.HandlerMapping;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class AuditLogRequestDetailsTest {
    private final AuditLogRequestDetails details = new AuditLogRequestDetails(new ObjectMapper());

    @Test
    void redactsCredentialsAndPersonalDataWhileKeepingUsefulRequestDetails() throws Exception {
        String sql = "select " + "confidential_data ".repeat(40);
        String json = "{\"jobName\":\"daily-sales\",\"jobType\":\"SQL\",\"password\":\"plain-secret\","
                + "\"sql\":\"" + sql + "\",\"redisUrl\":\"redis://user:pass@host/0\","
                + "\"feAddress\":\"sr-prod.internal:9030\",\"address\":\"88 Example Road\",\"email\":\"admin@example.com\","
                + "\"phone\":\"123456789\",\"compass\":\"north\",\"monkey\":\"banana\","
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
        assertTrue(summary.parameters().contains(sql));
        assertTrue(summary.parameters().contains("sr-prod.internal:9030"));
        assertTrue(summary.parameters().contains("north"));
        assertTrue(summary.parameters().contains("banana"));
        assertTrue(!summary.parameters().contains("88 Example Road"));
        assertTrue(summary.parameters().contains("[凭证已脱敏]"));
        assertTrue(summary.parameters().contains("[已脱敏]"));
        assertTrue(!summary.parameters().contains("plain-secret"));
        assertTrue(!summary.parameters().contains("api-secret"));
        assertTrue(summary.parameters().contains("generic-secret"));
        assertTrue(!summary.parameters().contains("env-secret"));
        assertTrue(!summary.parameters().contains("user:pass"));
        assertTrue(!summary.parameters().contains("query-secret"));
        assertTrue(!summary.parameters().contains("admin@example.com"));
        assertTrue(!summary.parameters().contains("123456789"));
        assertTrue(!summary.parameters().contains("88 Example Road"));
        assertEquals("Flink 作业", summary.resourceType());
        assertEquals("daily-sales", summary.resourceName());
    }

    @Test
    void readsCachedBodyWhenServletAddsAnOuterRequestWrapper() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRequestURI("/api/jobs");
        request.setMethod("POST");
        request.setContentType("application/json");
        request.setContent("{\"jobName\":\"outer-wrapper-job\"}".getBytes(java.nio.charset.StandardCharsets.UTF_8));
        ContentCachingRequestWrapper cached = new ContentCachingRequestWrapper(request, 16 * 1024);
        cached.setAttribute(AuditLogRequestFilter.CACHED_REQUEST_ATTRIBUTE, cached);
        cached.getInputStream().readAllBytes();
        HttpServletRequestWrapper outer = new HttpServletRequestWrapper(cached) { };

        AuditLogRequestDetails.Summary summary = details.summarize(outer);

        assertTrue(summary.parameters().contains("outer-wrapper-job"));
        assertEquals("outer-wrapper-job", summary.resourceName());
    }

    @ParameterizedTest
    @CsvSource({
            "/api/data-sources/5:check,数据源,5",
            "/api/starrocks/connections/2:check,StarRocks 连接,2",
            "/api/flink-monitoring/test,Flink 监控,",
            "/api/debezium/jobs/12:deploy,Debezium CDC 作业,12",
            "/api/fluss/topics,Fluss Topic,",
            "/api/kafka/clusters/9,Kafka 集群,9",
            "/api/jobs/250/versions,发布版本,",
            "/api/jobs/250/versions/7:retry-image-build,发布版本,7",
            "/api/jobs:export,作业,"
    })
    void classifiesResourcesAndKeepsIdsAttachedToTheCorrectObject(String path, String label, String id) {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", path);
        var summary = details.summarize(request);

        assertEquals(label, summary.resourceType());
        assertEquals(id, summary.resourceId());
    }

    @Test
    void usesTheMatchedRouteInsteadOfNamesInThePath() {
        var request = new MockHttpServletRequest("DELETE", "/api/fluss/topics/jobs");
        request.setAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE, "/api/fluss/topics/{topicName}");
        request.setAttribute(HandlerMapping.URI_TEMPLATE_VARIABLES_ATTRIBUTE, java.util.Map.of("topicName", "jobs"));
        var summary = details.summarize(request);

        assertEquals("Fluss Topic", summary.resourceType());
        assertEquals("jobs", summary.resourceName());
        assertNull(summary.resourceId());
    }

    @Test
    void usesTheImportedJobRatherThanOtherFieldsInTheDocument() throws Exception {
        var summary = summarizeJson("/api/jobs:validate-import", """
                {"document":{"name":"bundle","jobs":[{"jobName":"sap-stock-to-paimon-poc","jobType":"SQL"}]}}
                """);
        assertEquals("Flink 作业", summary.resourceType());
        assertEquals("sap-stock-to-paimon-poc", summary.resourceName());

        var batch = summarizeJson("/api/jobs:import", """
                {"document":{"jobs":[{"jobName":"orders","jobType":"SQL"},{"jobName":"inventory","jobType":"DB_SQL"}]}}
                """);
        assertEquals("作业", batch.resourceType());
        assertEquals("2 个作业", batch.resourceName());
    }

    @Test
    void recordsTheDirectoryNameAndActualJobType() throws Exception {
        var group = summarizeJson("/api/jobs/groups", "{\"jobGroup\":\"learning/sap\"}");
        assertEquals("作业目录", group.resourceType());
        assertEquals("learning/sap", group.resourceName());

        var job = summarizeJson("/api/jobs/250", "{\"jobType\":\"DB_SQL\",\"jobName\":\"report\"}");
        assertEquals("DB SQL 作业", job.resourceType());
        assertEquals("250", job.resourceId());
    }

    @Test
    void masksCredentialsInsideQuotedSqlOptions() throws Exception {
        String sql = "CREATE TABLE src (id INT) WITH ('http.auth.password' = 'test''secret', "
                + "'authorization' = 'Basic TEST_CREDENTIAL', 'connector' = 'http')";
        String request = new ObjectMapper().writeValueAsString(java.util.Map.of("jobName", "http", "content", sql));
        var summary = summarizeJson("/api/jobs", request);

        assertTrue(summary.parameters().contains("http.auth.password' = [已脱敏]"));
        assertTrue(summary.parameters().contains("authorization' = [已脱敏]"));
        assertTrue(summary.parameters().contains("connector' = 'http'"));
        assertTrue(!summary.parameters().contains("test''secret"));
        assertTrue(!summary.parameters().contains("TEST_CREDENTIAL"));
    }

    @Test
    void repairsOldLabelsInBothAuditViewsWithoutChangingTheRecord() {
        var record = new AuditLogRecord();
        record.setRequestPath("/api/jobs/groups");
        record.setResourceType("Flink 作业");
        assertEquals("作业目录", AuditLogRecordSummaryResponse.from(record).getResourceType());
        assertEquals("作业目录", AuditLogRecordResponse.from(record).getResourceType());
        assertEquals("Flink 作业", record.getResourceType());

        record.setRequestPath("/api/jobs:import");
        record.setResourceType(null);
        assertEquals("作业", AuditLogRecordSummaryResponse.from(record).getResourceType());
        record.setResourceType("DB SQL 作业");
        assertEquals("DB SQL 作业", AuditLogRecordResponse.from(record).getResourceType());
    }

    private AuditLogRequestDetails.Summary summarizeJson(String path, String json) throws Exception {
        var request = new MockHttpServletRequest("POST", path);
        request.setContentType("application/json");
        request.setContent(json.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        var wrapper = new ContentCachingRequestWrapper(request, 16 * 1024);
        wrapper.getInputStream().readAllBytes();
        return details.summarize(wrapper);
    }
}
