package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.mapper.FlinkJobBaselineMapper;
import com.rayflow.server.mapper.FlinkJobMapper;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.FlinkJobBaseline;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.request.flink.FlinkJobBaselineRequest;
import com.rayflow.server.model.response.flink.FlinkJobComparisonResponse;
import com.rayflow.server.model.response.flink.FlinkJobExportDocument;
import org.mockito.ArgumentCaptor;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.BeforeAll;
import org.apache.ibatis.builder.MapperBuilderAssistant;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class FlinkJobBaselineServiceTest {

    @BeforeAll
    static void initializeMybatisMetadata() {
        MapperBuilderAssistant assistant = new MapperBuilderAssistant(new MybatisConfiguration(), "");
        TableInfoHelper.initTableInfo(assistant, FlinkJob.class);
        TableInfoHelper.initTableInfo(assistant, FlinkJobBaseline.class);
    }

    @Test
    void normalizesOnlyLineEndingsTrailingWhitespaceAndFinalBlankLines() {
        assertThat(FlinkJobBaselineService.normalizeSql("SELECT  1;  \r\n\r\n"))
                .isEqualTo("SELECT  1;");
        assertThat(FlinkJobBaselineService.normalizeSql("SELECT 'a b';"))
                .isNotEqualTo(FlinkJobBaselineService.normalizeSql("SELECT 'ab';"));
        assertThat(FlinkJobBaselineService.normalizeSql("select 1"))
                .isNotEqualTo(FlinkJobBaselineService.normalizeSql("SELECT 1"));
    }

    @Test
    void savesComparableFieldsFromRegularExportAndDiscardsImportOnlyConfiguration() throws Exception {
        FlinkJobBaselineMapper baselineMapper = mock(FlinkJobBaselineMapper.class);
        FlinkJobMapper jobMapper = mock(FlinkJobMapper.class);
        TenantAccessService tenantAccessService = mock(TenantAccessService.class);
        ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();
        FlinkJobBaselineService service = new FlinkJobBaselineService(
                baselineMapper, jobMapper, tenantAccessService, objectMapper);
        User user = new User();
        user.setId(9L);
        when(tenantAccessService.requireCurrentTenantId()).thenReturn(1L);
        when(tenantAccessService.requireCurrentUser()).thenReturn(user);
        when(baselineMapper.selectList(any())).thenReturn(List.of());

        FlinkJobExportDocument.JobDefinition sql = definition("orders", "dwd", "SELECT 1;");
        sql.setRuntime(FlinkJobExportDocument.RuntimeReference.builder().name("production").build());
        sql.setParallelism(4);
        sql.setFlinkConfig("{\"execution.checkpointing.interval\":\"10s\"}");
        FlinkJobExportDocument.JobDefinition jar = FlinkJobExportDocument.JobDefinition.builder()
                .jobName("jar-job").jobType("JAR").build();
        FlinkJobExportDocument export = FlinkJobExportDocument.builder()
                .schemaVersion(FlinkJobTransferService.SCHEMA_VERSION)
                .kind(FlinkJobTransferService.DOCUMENT_KIND)
                .jobs(List.of(sql, jar))
                .build();
        FlinkJobBaselineRequest request = new FlinkJobBaselineRequest();
        request.setBaselineName("生产草稿");
        request.setSourceFileName("rayflow-jobs.json");
        request.setDocument(export);

        service.save(request);

        ArgumentCaptor<FlinkJobBaseline> captor = ArgumentCaptor.forClass(FlinkJobBaseline.class);
        verify(baselineMapper).insert(captor.capture());
        FlinkJobBaseline saved = captor.getValue();
        FlinkJobExportDocument snapshot = objectMapper.readValue(saved.getSnapshotJson(), FlinkJobExportDocument.class);
        assertThat(saved.getJobCount()).isEqualTo(1);
        assertThat(snapshot.getJobs()).singleElement().satisfies(job -> {
            assertThat(job.getJobName()).isEqualTo("orders");
            assertThat(job.getContent()).isEqualTo("SELECT 1;");
            assertThat(job.getRuntime()).isNull();
            assertThat(job.getParallelism()).isEqualTo(4);
            assertThat(job.getFlinkConfig()).isEqualTo("{\"execution.checkpointing.interval\":\"10s\"}");
        });
    }

    @Test
    void comparesCurrentSavedSqlDraftsWithoutReadingVersionHistory() throws Exception {
        FlinkJobBaselineMapper baselineMapper = mock(FlinkJobBaselineMapper.class);
        FlinkJobMapper jobMapper = mock(FlinkJobMapper.class);
        TenantAccessService tenantAccessService = mock(TenantAccessService.class);
        ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();
        FlinkJobBaselineService service = new FlinkJobBaselineService(
                baselineMapper, jobMapper, tenantAccessService, objectMapper);

        FlinkJobExportDocument document = FlinkJobExportDocument.builder()
                .schemaVersion(FlinkJobTransferService.SCHEMA_VERSION)
                .kind(FlinkJobTransferService.DOCUMENT_KIND)
                .jobs(List.of(
                        definition("same", "ods", "SELECT 1;\r\n"),
                        definition("changed", "dwd", "SELECT old_value;"),
                        definition("prod-only", "dws", "SELECT 3;")))
                .build();
        FlinkJobBaseline baseline = new FlinkJobBaseline();
        baseline.setId(7L);
        baseline.setTenantId(1L);
        baseline.setBaselineName("生产草稿");
        baseline.setSnapshotJson(objectMapper.writeValueAsString(document));
        baseline.setJobCount(3);
        baseline.setStatus("ACTIVE");

        when(tenantAccessService.requireCurrentTenantId()).thenReturn(1L);
        when(baselineMapper.selectOne(any())).thenReturn(baseline);
        when(jobMapper.selectList(any())).thenReturn(List.of(
                job(1L, "same", "ods", "SELECT 1;  \n\n", null, "{}"),
                job(2L, "changed", "dwd", "SELECT new_value;", 4, "{\"execution.checkpointing.interval\":\"10s\"}"),
                job(3L, "test-only", "tmp", "SELECT 4;", 1, "{}")));

        FlinkJobComparisonResponse result = service.compare(7L);

        assertThat(result.getCounts()).containsEntry("IDENTICAL", 1L)
                .containsEntry("CHANGED", 1L)
                .containsEntry("TEST_ONLY", 1L)
                .containsEntry("PROD_ONLY", 1L);
        assertThat(result.getItems()).extracting(FlinkJobComparisonResponse.ComparisonItem::getStatus)
                .containsExactly("IDENTICAL", "CHANGED", "TEST_ONLY", "PROD_ONLY");
        assertThat(result.getItems().get(1).getDifferences())
                .containsExactly("SQL", "PARALLELISM", "FLINK_CONFIG");
    }

    private static FlinkJobExportDocument.JobDefinition definition(String name, String group, String sql) {
        return FlinkJobExportDocument.JobDefinition.builder()
                .jobName(name).jobGroup(group).jobType("SQL").content(sql).build();
    }

    private static FlinkJob job(Long id, String name, String group, String sql,
                                Integer parallelism, String flinkConfig) {
        FlinkJob job = new FlinkJob();
        job.setId(id);
        job.setJobName(name);
        job.setJobGroup(group);
        job.setJobType("SQL");
        job.setContent(sql);
        job.setParallelism(parallelism);
        job.setFlinkConfig(flinkConfig);
        return job;
    }
}
