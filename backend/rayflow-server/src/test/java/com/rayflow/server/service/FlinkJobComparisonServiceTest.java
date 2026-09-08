package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.mapper.FlinkJobMapper;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.response.flink.FlinkJobComparisonResponse;
import com.rayflow.server.model.response.flink.FlinkJobExportDocument;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.BeforeAll;
import org.apache.ibatis.builder.MapperBuilderAssistant;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class FlinkJobComparisonServiceTest {

    @BeforeAll
    static void initializeMybatisMetadata() {
        MapperBuilderAssistant assistant = new MapperBuilderAssistant(new MybatisConfiguration(), "");
        TableInfoHelper.initTableInfo(assistant, FlinkJob.class);
    }

    @Test
    void normalizesOnlyLineEndingsTrailingWhitespaceAndFinalBlankLines() {
        assertThat(FlinkJobComparisonService.normalizeSql("SELECT  1;  \r\n\r\n"))
                .isEqualTo("SELECT  1;");
        assertThat(FlinkJobComparisonService.normalizeSql("SELECT 'a b';"))
                .isNotEqualTo(FlinkJobComparisonService.normalizeSql("SELECT 'ab';"));
        assertThat(FlinkJobComparisonService.normalizeSql("select 1"))
                .isNotEqualTo(FlinkJobComparisonService.normalizeSql("SELECT 1"));
    }

    @Test
    void comparesCurrentSavedSqlDraftsWithoutReadingVersionHistory() throws Exception {
        FlinkJobMapper jobMapper = mock(FlinkJobMapper.class);
        TenantAccessService tenantAccessService = mock(TenantAccessService.class);
        ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();
        FlinkJobComparisonService service = new FlinkJobComparisonService(
                jobMapper, tenantAccessService, mock(ProjectAccessService.class), objectMapper);

        FlinkJobExportDocument.JobDefinition same = definition("same", "ods", "SELECT 1;\r\n");
        same.setExecutionMode("k8s-application");
        same.setParallelism(2);
        same.setFlinkConfig("{\"b\":2,\"a\":1}");
        same.setJobManagerMemory("1024m");
        same.setJobManagerCpu(1.0);
        same.setTaskManagerMemory("2048m");
        same.setTaskManagerCpu(2.0);
        same.setTaskSlots(2);
        FlinkJobExportDocument.JobDefinition changed = definition("changed", "dwd", "SELECT old_value;");
        changed.setRuntimeMode("STREAMING");
        changed.setExecutionMode("k8s-application");
        changed.setJobManagerMemory("1024m");
        FlinkJobExportDocument.JobDefinition standaloneSame = definition("standalone-same", "ods", "SELECT 5;");
        standaloneSame.setExecutionMode("standalone");
        standaloneSame.setJobManagerMemory("stale-production-value");
        FlinkJobExportDocument.JobDefinition modeChanged = definition("mode-changed", "ods", "SELECT 6;");
        modeChanged.setExecutionMode("standalone");
        FlinkJobExportDocument document = FlinkJobExportDocument.builder()
                .schemaVersion(FlinkJobTransferService.SCHEMA_VERSION)
                .kind(FlinkJobTransferService.DOCUMENT_KIND)
                .sourceWorkspaceName("生产工作空间")
                .jobs(List.of(
                        same,
                        changed,
                        standaloneSame,
                        modeChanged,
                        definition("prod-only", "dws", "SELECT 3;")))
                .build();
        Tenant localWorkspace = new Tenant();
        localWorkspace.setId(1L);
        localWorkspace.setTenantName("测试工作空间");
        when(tenantAccessService.requireCurrentTenant()).thenReturn(localWorkspace);
        FlinkJob sameLocal = job(1L, "same", "ods", "SELECT 1;  \n\n", 2, "{\"a\":1,\"b\":2}");
        sameLocal.setExecutionMode("k8s-application");
        sameLocal.setJobManagerMemory("1024m");
        sameLocal.setJobManagerCpu(1.0);
        sameLocal.setTaskManagerMemory("2048m");
        sameLocal.setTaskManagerCpu(2.0);
        sameLocal.setTaskSlots(2);
        FlinkJob changedLocal = job(2L, "changed", "dwd", "SELECT new_value;", 4,
                "{\"execution.checkpointing.interval\":\"10s\"}");
        changedLocal.setRuntimeMode("BATCH");
        changedLocal.setExecutionMode("k8s-application");
        changedLocal.setJobManagerMemory("2048m");
        FlinkJob standaloneLocal = job(4L, "standalone-same", "ods", "SELECT 5;", null, "{}");
        standaloneLocal.setExecutionMode("standalone");
        standaloneLocal.setJobManagerMemory("different-stale-local-value");
        FlinkJob modeChangedLocal = job(5L, "mode-changed", "ods", "SELECT 6;", null, "{}");
        modeChangedLocal.setExecutionMode("k8s-application");
        modeChangedLocal.setJobManagerMemory("2048m");
        when(jobMapper.selectList(any())).thenReturn(List.of(
                sameLocal,
                changedLocal,
                standaloneLocal,
                modeChangedLocal,
                job(3L, "test-only", "tmp", "SELECT 4;", 1, "{}")));

        FlinkJobComparisonResponse result = service.compareDocument(document);

        assertThat(result.getCounts()).containsEntry("IDENTICAL", 2L)
                .containsEntry("CHANGED", 2L)
                .containsEntry("TEST_ONLY", 1L)
                .containsEntry("PROD_ONLY", 1L);
        assertThat(result.getItems()).extracting(FlinkJobComparisonResponse.ComparisonItem::getStatus)
                .containsExactly("IDENTICAL", "CHANGED", "IDENTICAL", "CHANGED", "TEST_ONLY", "PROD_ONLY");
        assertThat(result.getItems().get(1).getDifferences())
                .containsExactly("SQL", "PARALLELISM", "RUNTIME_MODE", "FLINK_CONFIG", "FLINK_RESOURCES");
        assertThat(result.getItems().get(1).getLocalRuntimeMode()).isEqualTo("BATCH");
        assertThat(result.getItems().get(1).getProductionRuntimeMode()).isEqualTo("STREAMING");
        assertThat(result.getItems().get(2).getDifferences()).isEmpty();
        assertThat(result.getItems().get(3).getDifferences()).containsExactly("EXECUTION_MODE");
        assertThat(result.getLocalWorkspaceName()).isEqualTo("测试工作空间");
        assertThat(result.getProductionWorkspaceName()).isEqualTo("生产工作空间");
    }

    @Test
    void comparesJarDefinitionsFromLiveSource() throws Exception {
        FlinkJobMapper jobMapper = mock(FlinkJobMapper.class);
        TenantAccessService tenantAccessService = mock(TenantAccessService.class);
        ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();
        FlinkJobComparisonService service = new FlinkJobComparisonService(
                jobMapper, tenantAccessService, mock(ProjectAccessService.class), objectMapper);

        Tenant localWorkspace = new Tenant();
        localWorkspace.setId(1L);
        localWorkspace.setTenantName("开发");
        when(tenantAccessService.requireCurrentTenant()).thenReturn(localWorkspace);

        FlinkJob local = new FlinkJob();
        local.setId(11L);
        local.setJobName("jar-job");
        local.setJobGroup("batch");
        local.setJobType("JAR");
        local.setContent("artifact.jar");
        local.setMainClass("com.example.CurrentJob");
        local.setArgs("[\"--date\",\"2026-09-02\"]");
        local.setJarUri("local:///opt/flink/usrlib/artifact.jar");
        local.setFlinkConfig("{}");
        when(jobMapper.selectList(any())).thenReturn(List.of(local));

        FlinkJobExportDocument.JobDefinition production = FlinkJobExportDocument.JobDefinition.builder()
                .jobName("jar-job")
                .jobGroup("batch")
                .jobType("JAR")
                .content("artifact.jar")
                .mainClass("com.example.ProductionJob")
                .args("[\"--date\", \"2026-09-02\"]")
                .jarUri("local:///opt/flink/usrlib/artifact.jar")
                .flinkConfig("{}")
                .build();
        FlinkJobExportDocument document = FlinkJobExportDocument.builder()
                .schemaVersion(FlinkJobTransferService.SCHEMA_VERSION)
                .kind(FlinkJobTransferService.DOCUMENT_KIND)
                .sourceWorkspaceName("生产")
                .jobs(List.of(production))
                .build();

        FlinkJobComparisonResponse result = service.compareDocument(document);

        assertThat(result.getItems()).singleElement().satisfies(item -> {
            assertThat(item.getStatus()).isEqualTo("CHANGED");
            assertThat(item.getLocalJobType()).isEqualTo("JAR");
            assertThat(item.getProductionJobType()).isEqualTo("JAR");
            assertThat(item.getDifferences()).containsExactly("JAR");
            assertThat(item.getLocalJarConfig()).contains("com.example.CurrentJob");
            assertThat(item.getProductionJarConfig()).contains("com.example.ProductionJob");
        });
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
