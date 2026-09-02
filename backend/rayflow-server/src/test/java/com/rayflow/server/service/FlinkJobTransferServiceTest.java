package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.toolkit.support.SFunction;
import com.baomidou.mybatisplus.extension.conditions.query.LambdaQueryChainWrapper;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJarResource;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.enums.ResourceStatus;
import com.rayflow.server.model.response.flink.FlinkJobExportDocument;
import com.rayflow.server.model.response.flink.FlinkSqlDraftComparisonDocument;
import com.rayflow.server.model.response.flink.FlinkJobImportResponse;
import com.rayflow.server.model.response.flink.FlinkJobImportValidationResponse;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.Answers;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class FlinkJobTransferServiceTest {

    private final FlinkJobService flinkJobService = mock(FlinkJobService.class);
    private final FlinkClusterService flinkClusterService = mock(FlinkClusterService.class);
    private final FlinkJarResourceService flinkJarResourceService = mock(FlinkJarResourceService.class);
    private final NotificationChannelService notificationChannelService = mock(NotificationChannelService.class);
    private final TenantAccessService tenantAccessService = mock(TenantAccessService.class);
    private LambdaQueryChainWrapper<FlinkJob> jobQuery;
    private FlinkJobTransferService service;

    @BeforeEach
    @SuppressWarnings("unchecked")
    void setUp() {
        jobQuery = mock(LambdaQueryChainWrapper.class, Answers.RETURNS_SELF);
        when(flinkJobService.lambdaQuery()).thenReturn(jobQuery);
        when(jobQuery.eq(any(SFunction.class), any())).thenReturn(jobQuery);
        when(tenantAccessService.requireCurrentTenantId()).thenReturn(1L);
        when(flinkJobService.listCurrentTenantJobNames()).thenReturn(Set.of());
        service = new FlinkJobTransferService(
                flinkJobService,
                flinkClusterService,
                flinkJarResourceService,
                notificationChannelService,
                tenantAccessService);
    }

    @Test
    void comparisonExportIncludesAllCurrentSqlDraftsWithoutChangingRegularExport() {
        FlinkCluster cluster = cluster(7L, "production-runtime");
        FlinkJob sqlJob = job(2L, "events", "SQL", null);
        sqlJob.setContent("SELECT * FROM events;");
        when(jobQuery.list()).thenReturn(List.of(sqlJob));
        when(flinkClusterService.listCurrentTenantClusters()).thenReturn(List.of(cluster));
        when(flinkJarResourceService.listCurrentTenantResources()).thenReturn(List.of());
        when(notificationChannelService.listCurrentTenantChannelEntities()).thenReturn(List.of());

        FlinkSqlDraftComparisonDocument document = service.exportAllSqlDrafts();

        assertThat(document.getKind()).isEqualTo(FlinkJobTransferService.COMPARISON_DOCUMENT_KIND);
        assertThat(document.getSchemaVersion()).isEqualTo(FlinkJobTransferService.COMPARISON_SCHEMA_VERSION);
        assertThat(document.getJobs()).singleElement().satisfies(exported -> {
            assertThat(exported.getJobName()).isEqualTo("events");
            assertThat(exported.getContent()).isEqualTo("SELECT * FROM events;");
        });
    }

    @Test
    void singleAndBatchExportContainDefinitionsOnly() throws Exception {
        FlinkCluster cluster = cluster(7L, "production-compatible-runtime");
        FlinkJarResource sourceMainJar = resource(
                11L,
                "orders-job",
                "1.2.3",
                "sha256-orders",
                "USER_LIB",
                "s3://test-bucket/orders-job-1.2.3.jar");
        FlinkJob jarJob = job(1L, "orders", "JAR", sourceMainJar.getStorageUri());
        FlinkJob sqlJob = job(
                2L,
                "events",
                "SQL",
                "local:///opt/flink/usrlib/rayflow-flink-sql-runner.jar");
        sqlJob.setMainClass("com.rayflow.flink.sqlrunner.RayFlowSqlRunner");
        sqlJob.setArgs("--sql-file /opt/rayflow/jobs/job.sql --job-name-base64 ZXZlbnRz --parallelism 1 --custom value");

        when(flinkJobService.listDefinitionsRequired(List.of(1L))).thenReturn(List.of(jarJob));
        when(flinkJobService.listDefinitionsRequired(List.of(1L, 2L, 1L))).thenReturn(List.of(jarJob, sqlJob));
        when(flinkClusterService.listCurrentTenantClusters()).thenReturn(List.of(cluster));
        when(flinkJarResourceService.listCurrentTenantResources()).thenReturn(List.of(sourceMainJar));
        when(notificationChannelService.listCurrentTenantChannelEntities()).thenReturn(List.of());

        FlinkJobExportDocument single = service.exportJobs(List.of(1L));
        FlinkJobExportDocument batch = service.exportJobs(List.of(1L, 2L, 1L));
        String json = new ObjectMapper().findAndRegisterModules().writeValueAsString(batch);

        assertThat(single.getJobs()).hasSize(1);
        assertThat(batch.getJobs()).hasSize(2);
        assertThat(json)
                .doesNotContain("exportedAt")
                .doesNotContain("\"id\"")
                .doesNotContain("\"status\"")
                .doesNotContain("publishStatus")
                .doesNotContain("flinkJobId")
                .doesNotContain("currentExecutionId")
                .doesNotContain("applicationImage")
                .doesNotContain("latestVersion")
                .doesNotContain("savepoint")
                .doesNotContain("createdAt")
                .doesNotContain("updatedAt")
                .doesNotContain("executionLog")
                .doesNotContain("rayflow-flink-sql-runner.jar")
                .doesNotContain("com.rayflow.flink.sqlrunner.RayFlowSqlRunner")
                .doesNotContain("--sql-file");

        FlinkJobExportDocument.JobDefinition exportedJar = batch.getJobs().get(0);
        assertThat(exportedJar.getJarUri()).isNull();
        assertThat(exportedJar.getMainJar()).satisfies(reference -> {
            assertThat(reference.getName()).isEqualTo("orders-job");
            assertThat(reference.getVersion()).isEqualTo("1.2.3");
            assertThat(reference.getChecksum()).isEqualTo("sha256-orders");
            assertThat(reference.getLoadTarget()).isEqualTo("USER_LIB");
        });
        assertThat(batch.getJobs().get(1).getJarUri()).isNull();
        assertThat(batch.getJobs().get(1).getMainJar()).isNull();
        assertThat(batch.getJobs().get(1).getMainClass()).isNull();
        assertThat(batch.getJobs().get(1).getArgs()).isEqualTo("--custom value");
    }

    @Test
    void sqlRunnerUriIsPlatformRuntimeDetailRatherThanPortableJobDefinition() {
        FlinkJobExportDocument.JobDefinition definition = sqlDefinition("orders", "prod");
        definition.setJarUri("local:///opt/flink/usrlib/rayflow-flink-sql-runner.jar");
        definition.setMainClass("com.rayflow.flink.sqlrunner.RayFlowSqlRunner");
        definition.setArgs("--sql-file /opt/rayflow/jobs/job.sql --job-name-base64 b3JkZXJz --parallelism 1 --custom value");
        FlinkJobExportDocument document = FlinkJobExportDocument.builder()
                .schemaVersion(FlinkJobTransferService.SCHEMA_VERSION)
                .kind(FlinkJobTransferService.DOCUMENT_KIND)
                .jobs(List.of(definition))
                .build();
        FlinkCluster targetCluster = cluster(17L, "prod");
        when(flinkClusterService.listCurrentTenantClusters()).thenReturn(List.of(targetCluster));
        when(flinkJarResourceService.listCurrentTenantResources()).thenReturn(List.of());
        when(notificationChannelService.listCurrentTenantChannelEntities()).thenReturn(List.of());

        FlinkJobImportValidationResponse validation = service.validateImport(document);
        FlinkJob imported = ReflectionTestUtils.invokeMethod(
                service,
                "fromImportDefinition",
                definition,
                targetCluster,
                List.of(),
                List.of());

        assertThat(validation.isValid()).isTrue();
        assertThat(validation.getItems().get(0).getWarnings())
                .noneMatch(message -> message.contains("原始 URI"));
        assertThat(imported).isNotNull();
        assertThat(imported.getJarUri()).isNull();
        assertThat(imported.getMainClass()).isNull();
        assertThat(imported.getArgs()).isEqualTo("--custom value");
        verify(flinkJobService).validateAndNormalizeDefinition(any(FlinkJob.class), any(FlinkCluster.class));
    }

    @Test
    void preflightReportsTheSameDefinitionValidationFailureAsCreate() {
        FlinkCluster targetCluster = cluster(17L, "prod");
        FlinkJobExportDocument document = FlinkJobExportDocument.builder()
                .schemaVersion(FlinkJobTransferService.SCHEMA_VERSION)
                .kind(FlinkJobTransferService.DOCUMENT_KIND)
                .jobs(List.of(sqlDefinition("orders", "prod")))
                .build();
        when(flinkClusterService.listCurrentTenantClusters()).thenReturn(List.of(targetCluster));
        when(flinkJarResourceService.listCurrentTenantResources()).thenReturn(List.of());
        when(notificationChannelService.listCurrentTenantChannelEntities()).thenReturn(List.of());
        doThrow(new BusinessException(400, "SQL 运行模式不一致"))
                .when(flinkJobService).validateAndNormalizeDefinition(any(FlinkJob.class), any(FlinkCluster.class));

        FlinkJobImportValidationResponse validation = service.validateImport(document);

        assertThat(validation.isValid()).isFalse();
        assertThat(validation.getItems().get(0).getErrors()).contains("SQL 运行模式不一致");
    }

    @Test
    void importResolvesMainJarToTheTargetEnvironmentUri() {
        FlinkJobExportDocument.ResourceReference mainJar = FlinkJobExportDocument.ResourceReference.builder()
                .name("orders-job")
                .version("1.2.3")
                .checksum("sha256-orders")
                .loadTarget("USER_LIB")
                .build();
        FlinkJobExportDocument.JobDefinition definition = FlinkJobExportDocument.JobDefinition.builder()
                .jobName("orders")
                .jobType("JAR")
                .mainJar(mainJar)
                .runtime(FlinkJobExportDocument.RuntimeReference.builder().name("prod").build())
                .build();
        FlinkJarResource productionMainJar = resource(
                91L,
                "orders-job",
                "1.2.3",
                "sha256-orders",
                "USER_LIB",
                "s3://production-bucket/orders-job-1.2.3.jar");

        FlinkJob imported = ReflectionTestUtils.invokeMethod(
                service,
                "fromImportDefinition",
                definition,
                cluster(17L, "prod"),
                List.of(productionMainJar),
                List.of());

        assertThat(imported).isNotNull();
        assertThat(imported.getJarUri()).isEqualTo(productionMainJar.getStorageUri());
        assertThat(imported.getId()).isNull();
        assertThat(imported.getStatus()).isNull();
        assertThat(imported.getPublishStatus()).isNull();
        assertThat(imported.getCurrentExecutionId()).isNull();
        assertThat(imported.getApplicationImage()).isNull();
        assertThat(imported.getSavepointPath()).isNull();
    }

    @Test
    void batchImportPassesOnlyFreshDefinitionsToCreate() {
        FlinkCluster targetCluster = cluster(17L, "prod");
        FlinkJobExportDocument document = FlinkJobExportDocument.builder()
                .schemaVersion(FlinkJobTransferService.SCHEMA_VERSION)
                .kind(FlinkJobTransferService.DOCUMENT_KIND)
                .jobs(List.of(sqlDefinition("orders", "prod"), sqlDefinition("events", "prod")))
                .build();
        when(flinkClusterService.listCurrentTenantClusters()).thenReturn(List.of(targetCluster));
        when(flinkJarResourceService.listCurrentTenantResources()).thenReturn(List.of());
        when(notificationChannelService.listCurrentTenantChannelEntities()).thenReturn(List.of());
        when(flinkJobService.createJob(any(FlinkJob.class))).thenAnswer(invocation -> {
            FlinkJob job = invocation.getArgument(0);
            assertThat(job.getStatus()).isNull();
            assertThat(job.getPublishStatus()).isNull();
            assertThat(job.getCurrentExecutionId()).isNull();
            job.setStatus("CREATED");
            job.setPublishStatus("UNPUBLISHED");
            return job;
        });

        FlinkJobImportResponse result = service.importJobs(document);

        assertThat(result.getImportedCount()).isEqualTo(2);
        assertThat(result.getJobs()).extracting("jobName").containsExactly("orders", "events");
        assertThat(result.getJobs()).allSatisfy(job -> {
            assertThat(job.getStatus()).isEqualTo("CREATED");
            assertThat(job.getPublishStatus()).isEqualTo("UNPUBLISHED");
            assertThat(job.getFlinkJobId()).isNull();
            assertThat(job.getApplicationImage()).isNull();
            assertThat(job.getLatestVersionName()).isNull();
            assertThat(job.getCurrentRunningVersionName()).isNull();
        });
    }

    @Test
    void unknownHistoryFieldsAreCapturedForStrictImportValidation() throws Exception {
        String json = """
                {
                  "schemaVersion": 2,
                  "kind": "RayFlowFlinkJobs",
                  "jobs": [{
                    "jobName": "orders",
                    "runtime": {"name": "prod", "operatorStatusSnapshot": {}},
                    "status": "RUNNING",
                    "versions": [{"versionName": "V7"}],
                    "executionLogs": ["should-not-transfer"]
                  }]
                }
                """;

        FlinkJobExportDocument document = new ObjectMapper().readValue(json, FlinkJobExportDocument.class);

        assertThat(document.getJobs().get(0).getUnsupportedFields())
                .containsExactlyInAnyOrder("status", "versions", "executionLogs");
        assertThat(document.getJobs().get(0).getRuntime().getUnsupportedFields())
                .containsExactly("operatorStatusSnapshot");

        when(flinkClusterService.listCurrentTenantClusters()).thenReturn(List.of(cluster(17L, "prod")));
        when(flinkJarResourceService.listCurrentTenantResources()).thenReturn(List.of());
        when(notificationChannelService.listCurrentTenantChannelEntities()).thenReturn(List.of());

        FlinkJobImportValidationResponse validation = service.validateImport(document);

        assertThat(validation.isValid()).isFalse();
        assertThat(validation.getItems().get(0).getErrors())
                .anyMatch(message -> message.contains("不支持的字段") && message.contains("status"))
                .anyMatch(message -> message.contains("不支持的字段") && message.contains("operatorStatusSnapshot"));
    }

    @Test
    void rejectsLegacySchemaAndExportMetadata() throws Exception {
        FlinkJobExportDocument legacy = FlinkJobExportDocument.builder()
                .schemaVersion(1)
                .kind(FlinkJobTransferService.DOCUMENT_KIND)
                .jobs(List.of(sqlDefinition("orders", "prod")))
                .build();
        assertThrows(BusinessException.class, () -> service.validateImport(legacy));

        FlinkJobExportDocument comparisonSnapshot = FlinkJobExportDocument.builder()
                .schemaVersion(FlinkJobTransferService.SCHEMA_VERSION)
                .kind(FlinkJobTransferService.COMPARISON_DOCUMENT_KIND)
                .jobs(List.of(sqlDefinition("orders", "prod")))
                .build();
        assertThrows(BusinessException.class, () -> service.validateImport(comparisonSnapshot));

        String json = """
                {
                  "schemaVersion": 2,
                  "kind": "RayFlowFlinkJobs",
                  "exportedAt": "2026-08-01T10:00:00+08:00",
                  "jobs": [{"jobName": "orders", "runtime": {"name": "prod"}}]
                }
                """;
        FlinkJobExportDocument document = new ObjectMapper().readValue(json, FlinkJobExportDocument.class);

        assertThat(document.getUnsupportedFields()).containsExactly("exportedAt");
        assertThrows(BusinessException.class, () -> service.validateImport(document));
    }

    private static FlinkCluster cluster(Long id, String name) {
        FlinkCluster cluster = new FlinkCluster();
        cluster.setId(id);
        cluster.setClusterName(name);
        cluster.setClusterType("standalone");
        cluster.setDeploymentMode("session");
        return cluster;
    }

    private static FlinkJobExportDocument.JobDefinition sqlDefinition(String name, String runtimeName) {
        return FlinkJobExportDocument.JobDefinition.builder()
                .jobName(name)
                .jobType("SQL")
                .runtimeMode("STREAMING")
                .submitType("SQL_GATEWAY")
                .executionMode("standalone")
                .content("SELECT 1")
                .parallelism(1)
                .runtime(FlinkJobExportDocument.RuntimeReference.builder().name(runtimeName).build())
                .build();
    }

    private static FlinkJarResource resource(
            Long id,
            String name,
            String version,
            String checksum,
            String loadTarget,
            String storageUri) {
        FlinkJarResource resource = new FlinkJarResource();
        resource.setId(id);
        resource.setResourceName(name);
        resource.setResourceVersion(version);
        resource.setChecksum(checksum);
        resource.setLoadTarget(loadTarget);
        resource.setStorageUri(storageUri);
        resource.setStatus(ResourceStatus.ACTIVE.value());
        return resource;
    }

    private static FlinkJob job(Long id, String name, String type, String jarUri) {
        FlinkJob job = new FlinkJob();
        job.setId(id);
        job.setJobName(name);
        job.setJobType(type);
        job.setClusterId(7L);
        job.setJarUri(jarUri);
        job.setContent("SELECT 1");
        job.setStatus("RUNNING");
        job.setPublishStatus("PUBLISHED");
        job.setFlinkJobId("source-flink-job-id");
        job.setCurrentExecutionId(501L);
        job.setApplicationImage("registry.test/jobs/orders:v7");
        job.setLatestVersionName("V7");
        job.setCurrentRunningVersionName("V6");
        job.setLatestVersionImageUri("registry.test/jobs/orders:v7");
        job.setLatestVersionImagePublishStatus("SUCCESS");
        job.setLatestVersionImageBuildTaskId("build-task-1");
        job.setSavepointPath("s3://test/savepoints/orders");
        return job;
    }
}
