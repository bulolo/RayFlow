package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.response.job.JobComparisonResponse;
import com.rayflow.server.model.response.job.JobExportDocument;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.BeforeAll;
import org.apache.ibatis.builder.MapperBuilderAssistant;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class JobComparisonServiceTest {

    @BeforeAll
    static void initializeMybatisMetadata() {
        MapperBuilderAssistant assistant = new MapperBuilderAssistant(new MybatisConfiguration(), "");
        TableInfoHelper.initTableInfo(assistant, Job.class);
    }

    @Test
    void normalizesOnlyLineEndingsTrailingWhitespaceAndFinalBlankLines() {
        assertThat(JobComparisonService.normalizeSql("SELECT  1;  \r\n\r\n"))
                .isEqualTo("SELECT  1;");
        assertThat(JobComparisonService.normalizeSql("SELECT 'a b';"))
                .isNotEqualTo(JobComparisonService.normalizeSql("SELECT 'ab';"));
        assertThat(JobComparisonService.normalizeSql("select 1"))
                .isNotEqualTo(JobComparisonService.normalizeSql("SELECT 1"));
    }

    @Test
    void comparesCurrentSavedSqlDraftsWithoutReadingVersionHistory() throws Exception {
        JobMapper jobMapper = mock(JobMapper.class);
        TenantAccessService tenantAccessService = mock(TenantAccessService.class);
        ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();
        JobComparisonService service = new JobComparisonService(
                jobMapper, tenantAccessService, objectMapper, comparisonPermissions());

        JobExportDocument.JobDefinition same = definition("same", "ods", "SELECT 1;\r\n");
        same.setExecutionMode("k8s-application");
        same.setParallelism(2);
        same.setFlinkConfig("{\"b\":2,\"a\":1}");
        same.setJobManagerMemory("1024m");
        same.setJobManagerCpu(1.0);
        same.setTaskManagerMemory("2048m");
        same.setTaskManagerCpu(2.0);
        same.setTaskSlots(2);
        JobExportDocument.JobDefinition changed = definition("changed", "dwd", "SELECT old_value;");
        changed.setRuntimeMode("STREAMING");
        changed.setExecutionMode("k8s-application");
        changed.setJobManagerMemory("1024m");
        JobExportDocument.JobDefinition standaloneSame = definition("standalone-same", "ods", "SELECT 5;");
        standaloneSame.setExecutionMode("standalone");
        standaloneSame.setJobManagerMemory("stale-production-value");
        JobExportDocument.JobDefinition modeChanged = definition("mode-changed", "ods", "SELECT 6;");
        modeChanged.setExecutionMode("standalone");
        JobExportDocument document = JobExportDocument.builder()
                .schemaVersion(JobTransferService.SCHEMA_VERSION)
                .kind(JobTransferService.DOCUMENT_KIND)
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
        Job sameLocal = job(1L, "same", "ods", "SELECT 1;  \n\n", 2, "{\"a\":1,\"b\":2}");
        sameLocal.setExecutionMode("k8s-application");
        sameLocal.setJobManagerMemory("1024m");
        sameLocal.setJobManagerCpu(1.0);
        sameLocal.setTaskManagerMemory("2048m");
        sameLocal.setTaskManagerCpu(2.0);
        sameLocal.setTaskSlots(2);
        Job changedLocal = job(2L, "changed", "dwd", "SELECT new_value;", 4,
                "{\"execution.checkpointing.interval\":\"10s\"}");
        changedLocal.setRuntimeMode("BATCH");
        changedLocal.setExecutionMode("k8s-application");
        changedLocal.setJobManagerMemory("2048m");
        Job standaloneLocal = job(4L, "standalone-same", "ods", "SELECT 5;", null, "{}");
        standaloneLocal.setExecutionMode("standalone");
        standaloneLocal.setJobManagerMemory("different-stale-local-value");
        Job modeChangedLocal = job(5L, "mode-changed", "ods", "SELECT 6;", null, "{}");
        modeChangedLocal.setExecutionMode("k8s-application");
        modeChangedLocal.setJobManagerMemory("2048m");
        when(jobMapper.selectList(any())).thenReturn(List.of(
                sameLocal,
                changedLocal,
                standaloneLocal,
                modeChangedLocal,
                job(3L, "test-only", "tmp", "SELECT 4;", 1, "{}")));

        JobComparisonResponse result = service.compareDocument(document);

        assertThat(result.getCounts()).containsEntry("IDENTICAL", 2L)
                .containsEntry("CHANGED", 2L)
                .containsEntry("TEST_ONLY", 1L)
                .containsEntry("PROD_ONLY", 1L);
        assertThat(result.getItems()).extracting(JobComparisonResponse.ComparisonItem::getStatus)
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
        JobMapper jobMapper = mock(JobMapper.class);
        TenantAccessService tenantAccessService = mock(TenantAccessService.class);
        ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();
        JobComparisonService service = new JobComparisonService(
                jobMapper, tenantAccessService, objectMapper, comparisonPermissions());

        Tenant localWorkspace = new Tenant();
        localWorkspace.setId(1L);
        localWorkspace.setTenantName("开发");
        when(tenantAccessService.requireCurrentTenant()).thenReturn(localWorkspace);

        Job local = new Job();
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

        JobExportDocument.JobDefinition production = JobExportDocument.JobDefinition.builder()
                .jobName("jar-job")
                .jobGroup("batch")
                .jobType("JAR")
                .content("artifact.jar")
                .mainClass("com.example.ProductionJob")
                .args("[\"--date\", \"2026-09-02\"]")
                .jarUri("local:///opt/flink/usrlib/artifact.jar")
                .flinkConfig("{}")
                .build();
        JobExportDocument document = JobExportDocument.builder()
                .schemaVersion(JobTransferService.SCHEMA_VERSION)
                .kind(JobTransferService.DOCUMENT_KIND)
                .sourceWorkspaceName("生产")
                .jobs(List.of(production))
                .build();

        JobComparisonResponse result = service.compareDocument(document);

        assertThat(result.getItems()).singleElement().satisfies(item -> {
            assertThat(item.getStatus()).isEqualTo("CHANGED");
            assertThat(item.getLocalJobType()).isEqualTo("JAR");
            assertThat(item.getProductionJobType()).isEqualTo("JAR");
            assertThat(item.getDifferences()).containsExactly("JAR");
            assertThat(item.getLocalJarConfig()).contains("com.example.CurrentJob");
            assertThat(item.getProductionJarConfig()).contains("com.example.ProductionJob");
        });
    }

    @Test
    void comparesShellAndStarRocksContentAndTypeSpecificSettings() {
        JobMapper mapper = mock(JobMapper.class);
        TenantAccessService access = mock(TenantAccessService.class);
        Tenant tenant = new Tenant(); tenant.setId(1L); tenant.setTenantName("local");
        when(access.requireCurrentTenant()).thenReturn(tenant);
        Job shell = job(1L, "script", "ops", "echo old", 99, "{}");
        shell.setJobType("SHELL"); shell.setShellWorkingDirectory("/old");
        Job star = job(2L, "query", "ops", "SELECT 1", 99, "{}");
        star.setJobType("STARROCKS_SQL"); star.setStarrocksStatementType("QUERY");
        when(mapper.selectList(any())).thenReturn(List.of(shell, star));
        var sourceShell = definition("script", "ops", "echo new");
        sourceShell.setJobType("SHELL"); sourceShell.setShellWorkingDirectory("/new");
        var sourceStar = definition("query", "ops", "SELECT 2");
        sourceStar.setJobType("STARROCKS_SQL"); sourceStar.setStarrocksStatementType("QUERY");
        sourceStar.setStarrocksResultAssertions("[{\"column\":\"count\",\"operator\":\">\",\"value\":0}]");
        var onlySource = definition("new-shell", "ops", "echo new"); onlySource.setJobType("SHELL");
        var document = JobExportDocument.builder().kind(JobTransferService.DOCUMENT_KIND)
                .schemaVersion(JobTransferService.SCHEMA_VERSION).jobs(List.of(sourceShell, sourceStar, onlySource)).build();
        var result = new JobComparisonService(mapper, access, new ObjectMapper(), comparisonPermissions()).compareDocument(document);
        assertThat(result.getItems().get(0).getDifferences()).containsExactly("SHELL", "JOB_CONFIG");
        assertThat(result.getItems().get(0).getProductionJobConfig()).contains("/new");
        assertThat(result.getItems().get(1).getDifferences()).containsExactly("SQL", "JOB_CONFIG");
        assertThat(result.getItems().get(1).getProductionJobConfig()).contains("resultAssertions");
        assertThat(result.getItems().get(2).getStatus()).isEqualTo("PROD_ONLY");
        shell.setContent("echo new"); shell.setShellWorkingDirectory("/new");
        star.setContent("SELECT 2"); star.setStarrocksResultAssertions(sourceStar.getStarrocksResultAssertions());
        var same = new JobComparisonService(mapper, access, new ObjectMapper(), comparisonPermissions()).compareDocument(document);
        assertThat(same.getCounts()).containsEntry("IDENTICAL", 2L);
    }

    @Test
    void comparisonDoesNotExposeTypesWithoutReadAndTransferPermission() {
        JobMapper mapper = mock(JobMapper.class);
        TenantAccessService access = mock(TenantAccessService.class);
        Tenant tenant = new Tenant(); tenant.setId(1L);
        when(access.requireCurrentTenant()).thenReturn(tenant);
        WorkspacePermissionService permissions = mock(WorkspacePermissionService.class);
        when(permissions.jobTypesWithPermission("read")).thenReturn(List.of("SQL", "JAR"));
        when(permissions.jobTypesWithPermission("transfer")).thenReturn(List.of("SHELL", "STARROCKS_SQL"));
        var secret = definition("restricted-shell", "ops", "secret script"); secret.setJobType("SHELL");
        var document = JobExportDocument.builder().kind(JobTransferService.DOCUMENT_KIND)
                .schemaVersion(JobTransferService.SCHEMA_VERSION).jobs(List.of(secret)).build();
        var result = new JobComparisonService(mapper, access, new ObjectMapper(), permissions).compareDocument(document);
        assertThat(result.getItems()).isEmpty();
        org.mockito.Mockito.verify(mapper, org.mockito.Mockito.never()).selectList(any());
    }

    private static WorkspacePermissionService comparisonPermissions() {
        WorkspacePermissionService permissions = mock(WorkspacePermissionService.class);
        when(permissions.jobTypesWithPermission("read")).thenReturn(List.of("SQL", "JAR", "SHELL", "STARROCKS_SQL"));
        when(permissions.jobTypesWithPermission("transfer")).thenReturn(List.of("SQL", "JAR", "SHELL", "STARROCKS_SQL"));
        return permissions;
    }

    private static JobExportDocument.JobDefinition definition(String name, String group, String sql) {
        return JobExportDocument.JobDefinition.builder()
                .jobName(name).jobGroup(group).jobType("SQL").content(sql).build();
    }

    private static Job job(Long id, String name, String group, String sql,
                                Integer parallelism, String flinkConfig) {
        Job job = new Job();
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
