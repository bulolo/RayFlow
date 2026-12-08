package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.model.request.job.JobRequest;
import com.rayflow.server.model.request.resource.JobTemplateRequest;
import com.rayflow.server.model.request.scheduler.SchedulerWorkflowBundle;
import com.rayflow.server.model.response.job.JobExportDocument;
import com.rayflow.server.model.response.job.JobResponse;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class JobTypeCompatibilityTest {

    private final ObjectMapper objectMapper = new ObjectMapper();

    @Test
    void readsLegacyJobRequestsExportsAndSnapshotsAsDbSql() throws Exception {
        String legacy = """
                {"jobType":"STARROCKS_SQL","executionMode":"starrocks-sql","starrocksConnectionId":2}
                """;
        JobRequest request = objectMapper.readValue(legacy, JobRequest.class);
        assertThat(request.getJobType()).isEqualTo("DB_SQL");
        assertThat(request.getExecutionMode()).isEqualTo("db-sql");
        assertThat(request.getStarrocksConnectionId()).isEqualTo(2L);

        JobResponse snapshot = objectMapper.readValue(legacy, JobResponse.class);
        assertThat(snapshot.getJobType()).isEqualTo("DB_SQL");
        assertThat(snapshot.getExecutionMode()).isEqualTo("db-sql");
        assertThat(snapshot.getStarrocksConnectionId()).isEqualTo(2L);

        var exported = objectMapper.readValue("""
                {"jobType":"STARROCKS_SQL","executionMode":"starrocks-sql","starRocks":{"name":"warehouse"}}
                """, JobExportDocument.JobDefinition.class);
        assertThat(exported.getUnsupportedFields()).isEmpty();
        assertThat(exported.getJobType()).isEqualTo("DB_SQL");
        assertThat(exported.getExecutionMode()).isEqualTo("db-sql");
        assertThat(exported.getStarRocks().getName()).isEqualTo("warehouse");

        assertThat(objectMapper.readValue("{\"jobType\":\"STARROCKS_SQL\"}", JobTemplateRequest.class).getJobType())
                .isEqualTo("DB_SQL");
    }

    @Test
    void readsPublishedWorkflowNodesAndLegacyImportBindingsAsDbSql() throws Exception {
        var snapshot = SchedulerWorkflowSnapshot.read(objectMapper, """
                {"nodes":[{"nodeKey":"check","nodeType":"STARROCKS_SQL","jobType":"STARROCKS_SQL","jobId":184}]}
                """);
        var node = snapshot.definition().getNodes().get(0);
        assertThat(node.getNodeType()).isEqualTo("DB_SQL");
        assertThat(node.getJobType()).isEqualTo("DB_SQL");
        assertThat(node.getJobId()).isEqualTo(184L);

        var bundle = objectMapper.readValue("""
                {"definition":{"nodes":[{"nodeKey":"check","nodeType":"STARROCKS_SQL"}]},
                 "bindings":[{"nodeKey":"check","jobName":"warehouse-check","jobType":"STARROCKS_SQL"}]}
                """, SchedulerWorkflowBundle.class);
        assertThat(bundle.getDefinition().getNodes().get(0).getNodeType()).isEqualTo("DB_SQL");
        assertThat(bundle.getBindings().get(0).getJobType()).isEqualTo("DB_SQL");
    }
}
