package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.mapper.FlinkJobBaselineMapper;
import com.rayflow.server.mapper.FlinkJobMapper;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.FlinkJobBaseline;
import com.rayflow.server.model.response.flink.FlinkJobComparisonResponse;
import com.rayflow.server.model.response.flink.FlinkSqlDraftComparisonDocument;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.BeforeAll;
import org.apache.ibatis.builder.MapperBuilderAssistant;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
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
    void comparesCurrentSavedSqlDraftsWithoutReadingVersionHistory() throws Exception {
        FlinkJobBaselineMapper baselineMapper = mock(FlinkJobBaselineMapper.class);
        FlinkJobMapper jobMapper = mock(FlinkJobMapper.class);
        TenantAccessService tenantAccessService = mock(TenantAccessService.class);
        ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();
        FlinkJobBaselineService service = new FlinkJobBaselineService(
                baselineMapper, jobMapper, tenantAccessService, objectMapper);

        FlinkSqlDraftComparisonDocument document = FlinkSqlDraftComparisonDocument.builder()
                .schemaVersion(FlinkJobTransferService.COMPARISON_SCHEMA_VERSION)
                .kind(FlinkJobTransferService.COMPARISON_DOCUMENT_KIND)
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
                job(1L, "same", "ods", "SELECT 1;  \n\n"),
                job(2L, "changed", "dwd", "SELECT new_value;"),
                job(3L, "test-only", "tmp", "SELECT 4;")));

        FlinkJobComparisonResponse result = service.compare(7L);

        assertThat(result.getCounts()).containsEntry("IDENTICAL", 1L)
                .containsEntry("SQL_CHANGED", 1L)
                .containsEntry("TEST_ONLY", 1L)
                .containsEntry("PROD_ONLY", 1L);
        assertThat(result.getItems()).extracting(FlinkJobComparisonResponse.ComparisonItem::getStatus)
                .containsExactly("IDENTICAL", "SQL_CHANGED", "TEST_ONLY", "PROD_ONLY");
    }

    private static FlinkSqlDraftComparisonDocument.SqlDraft definition(String name, String group, String sql) {
        return FlinkSqlDraftComparisonDocument.SqlDraft.builder()
                .jobName(name).jobGroup(group).content(sql).build();
    }

    private static FlinkJob job(Long id, String name, String group, String sql) {
        FlinkJob job = new FlinkJob();
        job.setId(id);
        job.setJobName(name);
        job.setJobGroup(group);
        job.setJobType("SQL");
        job.setContent(sql);
        return job;
    }
}
