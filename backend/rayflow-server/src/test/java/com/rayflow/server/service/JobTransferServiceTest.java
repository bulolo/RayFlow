package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.toolkit.support.SFunction;
import com.baomidou.mybatisplus.extension.conditions.query.LambdaQueryChainWrapper;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJarResource;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.ServerConnection;
import com.rayflow.server.model.entity.StarRocksConnection;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.enums.ResourceStatus;
import com.rayflow.server.model.request.job.JobCopyRequest;
import com.rayflow.server.model.response.job.JobExportDocument;
import com.rayflow.server.model.response.job.JobImportResponse;
import com.rayflow.server.model.response.job.JobImportValidationResponse;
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

class JobTransferServiceTest {

    private final JobService jobService = mock(JobService.class);
    private final FlinkClusterService flinkClusterService = mock(FlinkClusterService.class);
    private final FlinkJarResourceService flinkJarResourceService = mock(FlinkJarResourceService.class);
    private final NotificationChannelService notificationChannelService = mock(NotificationChannelService.class);
    private final ServerConnectionService serverConnectionService = mock(ServerConnectionService.class);
    private final StarRocksConnectionService starRocksConnectionService = mock(StarRocksConnectionService.class);
    private final TenantAccessService tenantAccessService = mock(TenantAccessService.class);
    private JobTransferService service;

    @BeforeEach
    @SuppressWarnings("unchecked")
    void setUp() {
        LambdaQueryChainWrapper<Job> jobQuery = mock(LambdaQueryChainWrapper.class, Answers.RETURNS_SELF);
        when(jobService.lambdaQuery()).thenReturn(jobQuery);
        when(jobQuery.eq(any(SFunction.class), any())).thenReturn(jobQuery);
        when(tenantAccessService.requireCurrentTenantId()).thenReturn(1L);
        Tenant tenant = new Tenant();
        tenant.setId(1L);
        tenant.setTenantName("测试工作空间");
        tenant.setTenantSlug("test");
        when(tenantAccessService.requireCurrentTenant()).thenReturn(tenant);
        when(jobService.listCurrentTenantJobNames()).thenReturn(Set.of());
        service = new JobTransferService(
                jobService,
                flinkClusterService,
                flinkJarResourceService,
                notificationChannelService,
                serverConnectionService,
                starRocksConnectionService,
                tenantAccessService);
    }

    @Test
    void copyPreservesRuntimeAndDeploymentDefinition() {
        Job source = job(1L, "orders", "SQL", null);
        source.setExecutionMode("k8s-application");
        source.setSubmitType("K8S_APPLICATION");
        JobCopyRequest request = new JobCopyRequest();
        request.setJobName("orders-copy");
        when(jobService.getRequired(1L)).thenReturn(source);
        when(jobService.createJob(any(Job.class))).thenAnswer(invocation -> invocation.getArgument(0));

        Job copied = service.copy(1L, request);

        assertThat(copied.getClusterId()).isEqualTo(source.getClusterId());
        assertThat(copied.getExecutionMode()).isEqualTo("k8s-application");
        assertThat(copied.getSubmitType()).isEqualTo("K8S_APPLICATION");
    }

    @Test
    void copyPreservesShellExecutionTarget() {
        Job source = job(1L, "cleanup", "SHELL", null);
        source.setClusterId(null);
        source.setServerConnectionId(9L);
        source.setShellWorkingDirectory("/opt/rayflow");
        when(jobService.getRequired(1L)).thenReturn(source);
        when(jobService.createJob(any(Job.class))).thenAnswer(invocation -> invocation.getArgument(0));

        Job copied = service.copy(1L, new JobCopyRequest());

        assertThat(copied.getClusterId()).isNull();
        assertThat(copied.getServerConnectionId()).isEqualTo(9L);
        assertThat(copied.getShellWorkingDirectory()).isEqualTo("/opt/rayflow");
    }

    @Test
    void copyAllowsReplacingOrClearingTagsAndOtherwisePreservesThem() {
        Job source = job(1L, "orders", "SQL", null);
        source.setJobTags("production,orders");
        when(jobService.getRequired(1L)).thenReturn(source);
        when(jobService.createJob(any(Job.class))).thenAnswer(invocation -> invocation.getArgument(0));
        JobCopyRequest request = new JobCopyRequest();

        assertThat(service.copy(1L, request).getJobTags()).isEqualTo("production,orders");
        assertThat(service.copy(1L, null).getJobTags()).isEqualTo("production,orders");

        request.setJobTags("test,orders");
        assertThat(service.copy(1L, request).getJobTags()).isEqualTo("test,orders");

        request.setJobTags("");
        assertThat(service.copy(1L, request).getJobTags()).isEmpty();
        assertThat(source.getJobTags()).isEqualTo("production,orders");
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
        Job jarJob = job(1L, "orders", "JAR", sourceMainJar.getStorageUri());
        Job sqlJob = job(
                2L,
                "events",
                "SQL",
                "local:///opt/flink/usrlib/rayflow-flink-sql-runner.jar");
        sqlJob.setMainClass("com.rayflow.flink.sqlrunner.RayFlowSqlRunner");
        sqlJob.setArgs("--sql-file /opt/rayflow/jobs/job.sql --job-name-base64 ZXZlbnRz --parallelism 1 --custom value");

        when(jobService.listDefinitionsRequired(List.of(1L))).thenReturn(List.of(jarJob));
        when(jobService.listDefinitionsRequired(List.of(1L, 2L, 1L))).thenReturn(List.of(jarJob, sqlJob));
        when(flinkClusterService.listCurrentTenantClusters()).thenReturn(List.of(cluster));
        when(flinkJarResourceService.listCurrentTenantResources()).thenReturn(List.of(sourceMainJar));
        when(notificationChannelService.listCurrentTenantChannelEntities()).thenReturn(List.of());

        JobExportDocument single = service.exportJobs(List.of(1L));
        JobExportDocument batch = service.exportJobs(List.of(1L, 2L, 1L));
        String json = new ObjectMapper().findAndRegisterModules().writeValueAsString(batch);

        assertThat(single.getJobs()).hasSize(1);
        assertThat(batch.getJobs()).hasSize(2);
        assertThat(batch.getSourceWorkspaceName()).isEqualTo("测试工作空间");
        assertThat(batch.getSourceWorkspaceSlug()).isEqualTo("test");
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

        JobExportDocument.JobDefinition exportedJar = batch.getJobs().get(0);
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
    void shellExportUsesPortableServerNameAndPassesImportPreflight() {
        Job shellJob = job(3L, "cleanup", "SHELL", null);
        shellJob.setClusterId(null);
        shellJob.setSubmitType("SSH");
        shellJob.setExecutionMode("remote-shell");
        shellJob.setServerConnectionId(9L);
        shellJob.setShellWorkingDirectory("/opt/rayflow");
        shellJob.setContent("hostname");
        ServerConnection server = new ServerConnection();
        server.setId(9L);
        server.setConnectionName("learning-worker");
        when(jobService.listDefinitionsRequired(List.of(3L))).thenReturn(List.of(shellJob));
        when(flinkClusterService.listCurrentTenantClusters()).thenReturn(List.of());
        when(flinkJarResourceService.listCurrentTenantResources()).thenReturn(List.of());
        when(notificationChannelService.listCurrentTenantChannelEntities()).thenReturn(List.of());
        when(serverConnectionService.listCurrentTenantConnections()).thenReturn(List.of(server));

        JobExportDocument document = service.exportJobs(List.of(3L));
        JobImportValidationResponse validation = service.validateImport(document);

        JobExportDocument.JobDefinition exported = document.getJobs().get(0);
        assertThat(exported.getRuntime()).isNull();
        assertThat(exported.getServer().getName()).isEqualTo("learning-worker");
        assertThat(exported.getShellWorkingDirectory()).isEqualTo("/opt/rayflow");
        assertThat(validation.isValid()).isTrue();
        verify(jobService).validateAndNormalizeDefinition(any(Job.class), org.mockito.ArgumentMatchers.isNull());
    }

    @Test
    void starRocksExportAndImportPreserveSqlModeAssertionsAndMapTargetConnectionByName() {
        Job source = job(4L, "dim_check", "DB_SQL", null);
        source.setClusterId(null);
        source.setStarrocksConnectionId(21L);
        source.setDatabaseSqlStatementType("QUERY");
        source.setDatabaseSqlResultAssertions("[{\"target\":\"ROW_COUNT\",\"operator\":\"EQ\",\"expectedValue\":\"0\"}]");
        source.setDatabaseSqlAssertionLogic("AND");
        source.setContent("SELECT id FROM dim_table WHERE id IS NULL");
        StarRocksConnection sourceConnection = starRocksConnection(21L, "source-starrocks");
        StarRocksConnection targetConnection = starRocksConnection(31L, "target-starrocks");
        when(jobService.listDefinitionsRequired(List.of(4L))).thenReturn(List.of(source));
        when(flinkClusterService.listCurrentTenantClusters()).thenReturn(List.of());
        when(flinkJarResourceService.listCurrentTenantResources()).thenReturn(List.of());
        when(notificationChannelService.listCurrentTenantChannelEntities()).thenReturn(List.of());
        when(serverConnectionService.listCurrentTenantConnections()).thenReturn(List.of());
        when(starRocksConnectionService.listCurrentTenantConnections()).thenReturn(List.of(sourceConnection, targetConnection));
        when(jobService.createJob(any(Job.class))).thenAnswer(invocation -> invocation.getArgument(0));

        JobExportDocument exported = service.exportJobs(List.of(4L));
        JobExportDocument.JobDefinition definition = exported.getJobs().get(0);
        assertThat(definition.getStarRocks().getName()).isEqualTo("source-starrocks");
        assertThat(definition.getDatabaseSqlStatementType()).isEqualTo("QUERY");
        assertThat(definition.getDatabaseSqlResultAssertions()).isEqualTo(source.getDatabaseSqlResultAssertions());
        assertThat(definition.getDatabaseSqlAssertionLogic()).isEqualTo("AND");
        assertThat(service.validateImport(exported).isValid()).isTrue();

        definition.getStarRocks().setName("target-starrocks");
        JobImportResponse imported = service.importJobs(exported);

        assertThat(imported.getImportedCount()).isEqualTo(1);
        verify(jobService).createJob(org.mockito.ArgumentMatchers.argThat(job ->
                "DB_SQL".equals(job.getJobType())
                        && Long.valueOf(31L).equals(job.getStarrocksConnectionId())
                        && "QUERY".equals(job.getDatabaseSqlStatementType())
                        && "AND".equals(job.getDatabaseSqlAssertionLogic())
                        && job.getDatabaseSqlResultAssertions().equals(source.getDatabaseSqlResultAssertions())
                        && job.getContent().equals(source.getContent())));
    }

    @Test
    void sqlRunnerUriIsPlatformRuntimeDetailRatherThanPortableJobDefinition() {
        JobExportDocument.JobDefinition definition = sqlDefinition("orders", "prod");
        definition.setJarUri("local:///opt/flink/usrlib/rayflow-flink-sql-runner.jar");
        definition.setMainClass("com.rayflow.flink.sqlrunner.RayFlowSqlRunner");
        definition.setArgs("--sql-file /opt/rayflow/jobs/job.sql --job-name-base64 b3JkZXJz --parallelism 1 --custom value");
        JobExportDocument document = JobExportDocument.builder()
                .schemaVersion(JobTransferService.SCHEMA_VERSION)
                .kind(JobTransferService.DOCUMENT_KIND)
                .jobs(List.of(definition))
                .build();
        FlinkCluster targetCluster = cluster(17L, "prod");
        when(flinkClusterService.listCurrentTenantClusters()).thenReturn(List.of(targetCluster));
        when(flinkJarResourceService.listCurrentTenantResources()).thenReturn(List.of());
        when(notificationChannelService.listCurrentTenantChannelEntities()).thenReturn(List.of());

        JobImportValidationResponse validation = service.validateImport(document);
        Job imported = ReflectionTestUtils.invokeMethod(
                service,
                "fromImportDefinition",
                definition,
                targetCluster,
                null,
                null,
                null,
                List.of(),
                List.of());

        assertThat(validation.isValid()).isTrue();
        assertThat(validation.getItems().get(0).getWarnings())
                .noneMatch(message -> message.contains("原始 URI"));
        assertThat(imported).isNotNull();
        assertThat(imported.getJarUri()).isNull();
        assertThat(imported.getMainClass()).isNull();
        assertThat(imported.getArgs()).isEqualTo("--custom value");
        verify(jobService).validateAndNormalizeDefinition(any(Job.class), any(FlinkCluster.class));
    }

    @Test
    void preflightReportsTheSameDefinitionValidationFailureAsCreate() {
        FlinkCluster targetCluster = cluster(17L, "prod");
        JobExportDocument document = JobExportDocument.builder()
                .schemaVersion(JobTransferService.SCHEMA_VERSION)
                .kind(JobTransferService.DOCUMENT_KIND)
                .jobs(List.of(sqlDefinition("orders", "prod")))
                .build();
        when(flinkClusterService.listCurrentTenantClusters()).thenReturn(List.of(targetCluster));
        when(flinkJarResourceService.listCurrentTenantResources()).thenReturn(List.of());
        when(notificationChannelService.listCurrentTenantChannelEntities()).thenReturn(List.of());
        doThrow(new BusinessException(400, "SQL 运行模式不一致"))
                .when(jobService).validateAndNormalizeDefinition(any(Job.class), any(FlinkCluster.class));

        JobImportValidationResponse validation = service.validateImport(document);

        assertThat(validation.isValid()).isFalse();
        assertThat(validation.getItems().get(0).getErrors()).contains("SQL 运行模式不一致");
    }

    @Test
    void importResolvesMainJarToTheTargetEnvironmentUri() {
        JobExportDocument.ResourceReference mainJar = JobExportDocument.ResourceReference.builder()
                .name("orders-job")
                .version("1.2.3")
                .checksum("sha256-orders")
                .loadTarget("USER_LIB")
                .build();
        JobExportDocument.JobDefinition definition = JobExportDocument.JobDefinition.builder()
                .jobName("orders")
                .jobType("JAR")
                .mainJar(mainJar)
                .runtime(JobExportDocument.RuntimeReference.builder().name("prod").build())
                .build();
        FlinkJarResource productionMainJar = resource(
                91L,
                "orders-job",
                "1.2.3",
                "sha256-orders",
                "USER_LIB",
                "s3://production-bucket/orders-job-1.2.3.jar");

        Job imported = ReflectionTestUtils.invokeMethod(
                service,
                "fromImportDefinition",
                definition,
                cluster(17L, "prod"),
                null,
                null,
                null,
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
        JobExportDocument.JobDefinition orders = sqlDefinition("orders", "prod");
        orders.setDescription("订单处理");
        orders.setJobTags("production,orders");
        orders.setDocUrl("https://docs.example.com/orders");
        JobExportDocument document = JobExportDocument.builder()
                .schemaVersion(JobTransferService.SCHEMA_VERSION)
                .kind(JobTransferService.DOCUMENT_KIND)
                .jobs(List.of(orders, sqlDefinition("events", "prod")))
                .build();
        when(flinkClusterService.listCurrentTenantClusters()).thenReturn(List.of(targetCluster));
        when(flinkJarResourceService.listCurrentTenantResources()).thenReturn(List.of());
        when(notificationChannelService.listCurrentTenantChannelEntities()).thenReturn(List.of());
        when(jobService.createJob(any(Job.class))).thenAnswer(invocation -> {
            Job job = invocation.getArgument(0);
            assertThat(job.getStatus()).isNull();
            assertThat(job.getPublishStatus()).isNull();
            assertThat(job.getCurrentExecutionId()).isNull();
            job.setStatus("CREATED");
            job.setPublishStatus("UNPUBLISHED");
            return job;
        });

        JobImportResponse result = service.importJobs(document);

        assertThat(result.getImportedCount()).isEqualTo(2);
        assertThat(result.getJobs()).extracting("jobName").containsExactly("orders", "events");
        assertThat(result.getJobs()).first().satisfies(job -> {
            assertThat(job.getDescription()).isEqualTo("订单处理");
            assertThat(job.getJobTags()).isEqualTo("production,orders");
            assertThat(job.getDocUrl()).isEqualTo("https://docs.example.com/orders");
        });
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
                  "schemaVersion": 3,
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

        JobExportDocument document = new ObjectMapper().readValue(json, JobExportDocument.class);

        assertThat(document.getJobs().get(0).getUnsupportedFields())
                .containsExactlyInAnyOrder("status", "versions", "executionLogs");
        assertThat(document.getJobs().get(0).getRuntime().getUnsupportedFields())
                .containsExactly("operatorStatusSnapshot");

        when(flinkClusterService.listCurrentTenantClusters()).thenReturn(List.of(cluster(17L, "prod")));
        when(flinkJarResourceService.listCurrentTenantResources()).thenReturn(List.of());
        when(notificationChannelService.listCurrentTenantChannelEntities()).thenReturn(List.of());

        JobImportValidationResponse validation = service.validateImport(document);

        assertThat(validation.isValid()).isFalse();
        assertThat(validation.getItems().get(0).getErrors())
                .anyMatch(message -> message.contains("不支持的字段") && message.contains("status"))
                .anyMatch(message -> message.contains("不支持的字段") && message.contains("operatorStatusSnapshot"));
    }

    @Test
    void rejectsLegacySchemaAndExportMetadata() throws Exception {
        JobExportDocument legacy = JobExportDocument.builder()
                .schemaVersion(1)
                .kind(JobTransferService.DOCUMENT_KIND)
                .jobs(List.of(sqlDefinition("orders", "prod")))
                .build();
        assertThrows(BusinessException.class, () -> service.validateImport(legacy));

        String json = """
                {
                  "schemaVersion": 3,
                  "kind": "RayFlowFlinkJobs",
                  "exportedAt": "2026-08-01T10:00:00+08:00",
                  "jobs": [{"jobName": "orders", "runtime": {"name": "prod"}}]
                }
                """;
        JobExportDocument document = new ObjectMapper().readValue(json, JobExportDocument.class);

        assertThat(document.getUnsupportedFields()).containsExactly("exportedAt");
        assertThrows(BusinessException.class, () -> service.validateImport(document));
    }

    @Test
    void overwriteUpdatesExistingIdAndCreatesOnlyMissingJobs() {
        var document = JobExportDocument.builder().schemaVersion(JobTransferService.SCHEMA_VERSION)
                .kind(JobTransferService.DOCUMENT_KIND)
                .jobs(List.of(sqlDefinition("orders", "prod"), sqlDefinition("new-job", "prod"))).build();
        when(flinkClusterService.listCurrentTenantClusters()).thenReturn(List.of(cluster(17L, "prod")));
        when(jobService.listCurrentTenantJobNames()).thenReturn(Set.of("orders"));
        when(jobService.createJob(any())).thenAnswer(invocation -> invocation.getArgument(0));
        org.mockito.Mockito.doAnswer(invocation -> {
            Job job = invocation.getArgument(1);
            job.setId(invocation.getArgument(0));
            return null;
        }).when(jobService).overwriteJobDefinition(org.mockito.ArgumentMatchers.eq(19L), any(Job.class));
        var result = service.importJobs(document, java.util.Map.of("orders", 19L));
        assertThat(result.getImportedCount()).isEqualTo(2);
        assertThat(result.getJobs()).extracting("jobName").containsExactly("orders", "new-job");
        var overwritten = org.mockito.ArgumentCaptor.forClass(Job.class);
        verify(jobService).overwriteJobDefinition(org.mockito.ArgumentMatchers.eq(19L), overwritten.capture());
        assertThat(overwritten.getValue().getClusterId()).isEqualTo(17L);
        assertThat(overwritten.getValue().getContent()).isEqualTo("SELECT 1");
        var created = org.mockito.ArgumentCaptor.forClass(Job.class);
        verify(jobService).createJob(created.capture());
        assertThat(created.getValue().getJobName()).isEqualTo("new-job");
    }

    private static FlinkCluster cluster(Long id, String name) {
        FlinkCluster cluster = new FlinkCluster();
        cluster.setId(id);
        cluster.setClusterName(name);
        cluster.setClusterType("standalone");
        cluster.setDeploymentMode("session");
        return cluster;
    }

    private static StarRocksConnection starRocksConnection(Long id, String name) {
        StarRocksConnection connection = new StarRocksConnection();
        connection.setId(id);
        connection.setConnectionName(name);
        connection.setFeAddress("starrocks.internal");
        connection.setQueryPort(9030);
        connection.setTenantId(1L);
        return connection;
    }

    private static JobExportDocument.JobDefinition sqlDefinition(String name, String runtimeName) {
        return JobExportDocument.JobDefinition.builder()
                .jobName(name)
                .jobType("SQL")
                .runtimeMode("STREAMING")
                .submitType("SQL_GATEWAY")
                .executionMode("standalone")
                .content("SELECT 1")
                .parallelism(1)
                .runtime(JobExportDocument.RuntimeReference.builder().name(runtimeName).build())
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

    private static Job job(Long id, String name, String type, String jarUri) {
        Job job = new Job();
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
