package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.mapper.FlinkJobBaselineMapper;
import com.rayflow.server.mapper.FlinkJobMapper;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.FlinkJobBaseline;
import com.rayflow.server.model.entity.Tenant;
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
        sql.setExecutionMode("k8s-application");
        sql.setParallelism(4);
        sql.setJobManagerMemory("2048m");
        sql.setJobManagerCpu(1.0);
        sql.setTaskManagerMemory("4096m");
        sql.setTaskManagerCpu(2.0);
        sql.setTaskSlots(4);
        sql.setFlinkConfig("{\"Parallelism.Default\":4,\"jobmanager.memory.process.size\":\"2048m\",\"execution.checkpointing.interval\":\"10s\"}");
        FlinkJobExportDocument.JobDefinition jar = FlinkJobExportDocument.JobDefinition.builder()
                .jobName("jar-job").jobType("JAR").build();
        FlinkJobExportDocument export = FlinkJobExportDocument.builder()
                .schemaVersion(FlinkJobTransferService.SCHEMA_VERSION)
                .kind(FlinkJobTransferService.DOCUMENT_KIND)
                .sourceWorkspaceName("生产工作空间")
                .sourceWorkspaceSlug("prod")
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
            assertThat(job.getExecutionMode()).isEqualTo("k8s-application");
            assertThat(job.getParallelism()).isEqualTo(4);
            assertThat(objectMapper.readTree(job.getFlinkConfig()))
                    .isEqualTo(objectMapper.readTree("{\"execution.checkpointing.interval\":\"10s\"}"));
            assertThat(job.getJobManagerMemory()).isEqualTo("2048m");
            assertThat(job.getJobManagerCpu()).isEqualTo(1.0);
            assertThat(job.getTaskManagerMemory()).isEqualTo("4096m");
            assertThat(job.getTaskManagerCpu()).isEqualTo(2.0);
            assertThat(job.getTaskSlots()).isEqualTo(4);
        });
        assertThat(snapshot.getSourceWorkspaceName()).isEqualTo("生产工作空间");
        assertThat(snapshot.getSourceWorkspaceSlug()).isEqualTo("prod");
    }

    @Test
    void comparesCurrentSavedSqlDraftsWithoutReadingVersionHistory() throws Exception {
        FlinkJobBaselineMapper baselineMapper = mock(FlinkJobBaselineMapper.class);
        FlinkJobMapper jobMapper = mock(FlinkJobMapper.class);
        TenantAccessService tenantAccessService = mock(TenantAccessService.class);
        ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();
        FlinkJobBaselineService service = new FlinkJobBaselineService(
                baselineMapper, jobMapper, tenantAccessService, objectMapper);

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
        FlinkJobBaseline baseline = new FlinkJobBaseline();
        baseline.setId(7L);
        baseline.setTenantId(1L);
        baseline.setBaselineName("生产草稿");
        baseline.setSnapshotJson(objectMapper.writeValueAsString(document));
        baseline.setJobCount(5);
        baseline.setStatus("ACTIVE");

        Tenant localWorkspace = new Tenant();
        localWorkspace.setId(1L);
        localWorkspace.setTenantName("测试工作空间");
        when(tenantAccessService.requireCurrentTenant()).thenReturn(localWorkspace);
        when(baselineMapper.selectOne(any())).thenReturn(baseline);
        FlinkJob sameLocal = job(1L, "same", "ods", "SELECT 1;  \n\n", 2, "{\"a\":1,\"b\":2}");
        sameLocal.setExecutionMode("k8s-application");
        sameLocal.setJobManagerMemory("1024m");
        sameLocal.setJobManagerCpu(1.0);
        sameLocal.setTaskManagerMemory("2048m");
        sameLocal.setTaskManagerCpu(2.0);
        sameLocal.setTaskSlots(2);
        FlinkJob changedLocal = job(2L, "changed", "dwd", "SELECT new_value;", 4,
                "{\"execution.checkpointing.interval\":\"10s\"}");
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

        FlinkJobComparisonResponse result = service.compare(7L);

        assertThat(result.getCounts()).containsEntry("IDENTICAL", 2L)
                .containsEntry("CHANGED", 2L)
                .containsEntry("TEST_ONLY", 1L)
                .containsEntry("PROD_ONLY", 1L);
        assertThat(result.getItems()).extracting(FlinkJobComparisonResponse.ComparisonItem::getStatus)
                .containsExactly("IDENTICAL", "CHANGED", "IDENTICAL", "CHANGED", "TEST_ONLY", "PROD_ONLY");
        assertThat(result.getItems().get(1).getDifferences())
                .containsExactly("SQL", "PARALLELISM", "FLINK_CONFIG", "FLINK_RESOURCES");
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
        FlinkJobBaselineService service = new FlinkJobBaselineService(
                mock(FlinkJobBaselineMapper.class), jobMapper, tenantAccessService, objectMapper);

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
