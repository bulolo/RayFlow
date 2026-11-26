package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.model.constants.BuiltinResourceNames;
import com.rayflow.server.model.entity.FlinkJarResource;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.request.flink.StreamParkMigrationRequest;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class StreamParkFlinkJobMigrationServiceTest {

    @Test
    void batchMigrationReadsSourceOnceAndSkipsEmptyVariableLookup() {
        JobMapper jobMapper = mock(JobMapper.class);
        JobService jobs = mock(JobService.class);
        FlinkClusterService clusterService = mock(FlinkClusterService.class);
        TenantAccessService access = mock(TenantAccessService.class);
        StreamParkSourceRepository repository = mock(StreamParkSourceRepository.class);
        BuiltinPluginService pluginService = mock(BuiltinPluginService.class);
        StreamParkMigrationSourceService sourceService = mock(StreamParkMigrationSourceService.class);
        StreamParkSourceRepository.ConnectionDetails connection =
                new StreamParkSourceRepository.ConnectionDetails("mysql", 3306, "streampark", "user", "password");
        FlinkCluster cluster = new FlinkCluster();
        cluster.setId(9L);
        when(access.requireCurrentTenantId()).thenReturn(3L);
        when(sourceService.requiredConnectionDetails()).thenReturn(connection);
        when(clusterService.getRequiredForTenant(9L, 3L)).thenReturn(cluster);
        when(repository.fetchJobsByNames(connection, List.of("job-a", "job-b")))
                .thenReturn(List.of(sourceJob("job-a", "batch", "com.example.A"),
                        sourceJob("job-b", "stream", "com.example.B")));
        StreamParkFlinkJobMigrationService service = new StreamParkFlinkJobMigrationService(
                jobMapper,
                jobs,
                clusterService,
                access,
                mock(VariableService.class),
                repository,
                new ObjectMapper(),
                mock(FlinkJarResourceService.class),
                pluginService,
                sourceService);

        var request = new StreamParkMigrationRequest();
        request.setJobNames(List.of("job-a", "job-b"));
        request.setClusterId(9L);
        var existing = new Job();
        existing.setId(11L);
        when(jobMapper.selectOne(any())).thenReturn(existing, (Job) null);

        var preview = service.preview(request);
        assertEquals(0, preview.getMigratedCount());
        assertEquals(9L, preview.getTargets().get(0).clusterId());
        assertTrue(preview.getTargets().get(0).overwritesExisting());
        verifyNoInteractions(jobs);

        request.setOverwriteJobNames(List.of());
        when(jobMapper.selectOne(any())).thenReturn(existing);
        assertThrows(BusinessException.class, () -> service.migrate(request));
        verifyNoInteractions(jobs);

        request.setOverwriteJobNames(List.of("job-a"));
        when(jobMapper.selectOne(any())).thenReturn(existing, (Job) null);
        assertEquals(2, service.migrate(request).getMigratedCount());
        verify(repository, times(3)).fetchJobsByNames(connection, List.of("job-a", "job-b"));
        verify(repository, never()).fetchVariables(any(), any());
        verify(jobs).createJob(any(Job.class));
        verify(jobs).updateJob(org.mockito.ArgumentMatchers.eq(11L), any(Job.class));
        verify(jobMapper, never()).insert(any(Job.class));
        verify(jobMapper, never()).updateById(any(Job.class));
    }

    @Test
    void selectsExactPaimonRuntimeAndMysqlDependenciesForCdcJarJob() {
        FlinkJarResourceService resourceService = mock(FlinkJarResourceService.class);
        when(resourceService.list(any(com.baomidou.mybatisplus.core.conditions.Wrapper.class))).thenReturn(platformResources());
        StreamParkFlinkJobMigrationService service = service(resourceService);
        StreamParkSourceRepository.SourceJob sourceJob = sourceJob(
                "paimon-mysql-cdc-user",
                "cdc,stream",
                " org.apache.paimon.flink.action.FlinkActions ");
        sourceJob.setArgs("mysql_sync_database --warehouse s3://lakedata/paimon");

        String dependencyRefs = service.resolveDependencyRefsForMigration(sourceJob, false, "99,1");

        assertEquals("99,2,10,3,4,5", dependencyRefs);
        assertTrue(StreamParkFlinkJobMigrationService.isPaimonCdcActionJob(sourceJob));
    }

    @Test
    void rewritesLegacyWarehouseForPaimonActionArguments() {
        assertEquals(
                "mysql_sync_database --warehouse s3://lakedata/rayflow-paimon",
                StreamParkFlinkJobMigrationService.normalizePaimonActionArgs(
                        "org.apache.paimon.flink.action.FlinkActions",
                        "mysql_sync_database --warehouse s3://lakedata/paimon"));
        assertEquals(
                "mysql_sync_database --warehouse s3://lakedata/paimon-backup",
                StreamParkFlinkJobMigrationService.normalizePaimonActionArgs(
                        "org.apache.paimon.flink.action.FlinkActions",
                        "mysql_sync_database --warehouse s3://lakedata/paimon-backup"));
    }

    @Test
    void selectsExactPaimonRuntimeAndKafkaDependenciesForCdcJarJob() {
        FlinkJarResourceService resourceService = mock(FlinkJarResourceService.class);
        when(resourceService.list(any(com.baomidou.mybatisplus.core.conditions.Wrapper.class))).thenReturn(platformResources());
        StreamParkSourceRepository.SourceJob sourceJob = sourceJob(
                "paimon-kafka-cdc-wms",
                "cdc,stream",
                "org.apache.paimon.flink.action.FlinkActions");
        sourceJob.setArgs("kafka_sync_database --warehouse s3://lakedata/paimon");

        String dependencyRefs = service(resourceService)
                .resolveDependencyRefsForMigration(sourceJob, false, "1");

        assertEquals("2,10,3,6", dependencyRefs);
    }

    @Test
    void rejectsUnsupportedPostgresDatabaseAction() {
        FlinkJarResourceService resourceService = mock(FlinkJarResourceService.class);
        when(resourceService.list(any(com.baomidou.mybatisplus.core.conditions.Wrapper.class))).thenReturn(platformResources());
        StreamParkSourceRepository.SourceJob sourceJob = sourceJob(
                "unsupported-postgres-database",
                "cdc,stream",
                "org.apache.paimon.flink.action.FlinkActions");
        sourceJob.setArgs("postgres_sync_database --warehouse s3://lakedata/rayflow-paimon");

        assertThrows(
                BusinessException.class,
                () -> service(resourceService).resolveDependencyRefsForMigration(sourceJob, false, ""));
    }

    @Test
    void addsPaimonRuntimeForNonCdcPaimonActionJob() {
        FlinkJarResourceService resourceService = mock(FlinkJarResourceService.class);
        when(resourceService.list(any(com.baomidou.mybatisplus.core.conditions.Wrapper.class))).thenReturn(platformResources());
        StreamParkFlinkJobMigrationService service = service(resourceService);
        StreamParkSourceRepository.SourceJob sourceJob = sourceJob(
                "remove-orphan-files-jar",
                "test,batch",
                "org.apache.paimon.flink.action.FlinkActions");

        String dependencyRefs = service.resolveDependencyRefsForMigration(sourceJob, false, "99");

        assertEquals("99,2,10", dependencyRefs);
        assertFalse(StreamParkFlinkJobMigrationService.isPaimonCdcActionJob(sourceJob));
    }

    @Test
    void infersSqlConnectorDependenciesAndRemovesStalePlatformRefs() {
        FlinkJarResourceService resourceService = mock(FlinkJarResourceService.class);
        when(resourceService.list(any(com.baomidou.mybatisplus.core.conditions.Wrapper.class))).thenReturn(platformResources());
        StreamParkSourceRepository.SourceJob sourceJob = sourceJob("mysql-source", "cdc,batch", "");
        sourceJob.setDecodedSql("CREATE TABLE src (id BIGINT) WITH ('connector' = 'mysql-cdc');\n"
                + "CREATE TABLE sink (id BIGINT) WITH ('connector' = 'paimon');");

        String dependencyRefs = service(resourceService)
                .resolveDependencyRefsForMigration(sourceJob, true, "99,6");

        assertEquals("99,2,10,11,4,5", dependencyRefs);
        assertEquals(Set.of(
                        BuiltinResourceNames.PAIMON_FLINK_JAR_RESOURCE,
                        BuiltinResourceNames.PAIMON_S3_JAR_RESOURCE,
                        BuiltinResourceNames.FLINK_HADOOP_JAR_RESOURCE,
                        BuiltinResourceNames.MYSQL_CDC_JAR_RESOURCE,
                        BuiltinResourceNames.MYSQL_DRIVER_JAR_RESOURCE),
                StreamParkFlinkJobMigrationService.inferSqlDependencyNames(sourceJob.getDecodedSql()));
    }

    @Test
    void includesDependencyDeclaredOnEffectiveSqlVersion() {
        FlinkJarResourceService resourceService = mock(FlinkJarResourceService.class);
        when(resourceService.list(any(com.baomidou.mybatisplus.core.conditions.Wrapper.class))).thenReturn(platformResources());
        StreamParkSourceRepository.SourceJob sourceJob = sourceJob("kafka-source", "stream", "");
        sourceJob.setDecodedSql("SELECT 1");
        sourceJob.setSqlDependency("flink-sql-connector-kafka");

        assertEquals("6", service(resourceService)
                .resolveDependencyRefsForMigration(sourceJob, true, null));
    }

    @Test
    void removesStalePlatformDependenciesButKeepsCustomRefsForSqlJob() {
        FlinkJarResourceService resourceService = mock(FlinkJarResourceService.class);
        when(resourceService.list(any(com.baomidou.mybatisplus.core.conditions.Wrapper.class))).thenReturn(platformResources());
        StreamParkSourceRepository.SourceJob sourceJob = sourceJob("plain-sql", "batch", "");
        sourceJob.setDecodedSql("SELECT 1");

        assertEquals("99", service(resourceService)
                .resolveDependencyRefsForMigration(sourceJob, true, "99,2,6"));
    }

    @Test
    void recognizesBatchTagForMigratedRuntimeMode() {
        StreamParkFlinkJobMigrationService service = service(mock(FlinkJarResourceService.class));

        assertTrue(service.isBatchJob(sourceJob("dim-bpm-office", "dim,batch", "")));
        assertFalse(service.isBatchJob(sourceJob("cdc-user", "cdc,stream", "")));
    }

    @Test
    void migratesAndValidatesK8sResourceOverrides() {
        Job job = new Job();
        job.setParallelism(1);
        StreamParkFlinkJobMigrationService.applyK8sResourceOverrides(job, Map.of(
                "jobmanager.memory.process.size", "2048 mb",
                "kubernetes.jobmanager.cpu.amount", "0.5",
                "taskmanager.memory.process.size", "2gb",
                "taskmanager.numberOfTaskSlots", 4,
                "parallelism.default", 3));

        assertEquals("2048Mi", job.getJobManagerMemory());
        assertEquals(0.5, job.getJobManagerCpu());
        assertEquals("2Gi", job.getTaskManagerMemory());
        assertEquals(4, job.getTaskSlots());
        assertEquals(3, job.getParallelism());
        assertThrows(BusinessException.class,
                () -> StreamParkFlinkJobMigrationService.applyK8sResourceOverrides(
                        new Job(), Map.of("taskmanager.numberOfTaskSlots", "many")));
    }

    @Test
    void removesPlatformControlledPipelineNameFromMigratedConfig() {
        Map<String, Object> config = new java.util.HashMap<>(Map.of(
                "Pipeline.Name", "legacy-name",
                "execution.checkpointing.interval", "30s"));

        StreamParkFlinkJobMigrationService.removePlatformControlledConfig(config);

        assertEquals(Map.of("execution.checkpointing.interval", "30s"), config);
    }

    @Test
    void rewritesLegacyWarehouseOnlyForPaimonCatalogVariable() {
        String value = "CREATE CATALOG `paimon-prod` WITH (\n'warehouse' = 's3://lakedata/paimon',\n'type' = 'paimon'\n);";

        assertEquals(
                "CREATE CATALOG `paimon-prod` WITH (\n'warehouse' = 's3://lakedata/rayflow-paimon',\n'type' = 'paimon'\n);\n\nUSE CATALOG `paimon-prod`;",
                StreamParkFlinkJobMigrationService.normalizeMigratedVariableValue("paimon-catalog", value, true));
        assertEquals(
                "CREATE CATALOG `paimon-prod` WITH (\n'warehouse' = 's3://lakedata/rayflow-paimon',\n'type' = 'paimon'\n);\n\nUSE CATALOG `paimon-prod`;",
                StreamParkFlinkJobMigrationService.normalizeMigratedVariableValue("paimon-prod-catalog", value, true));
        assertEquals(
                value,
                StreamParkFlinkJobMigrationService.normalizeMigratedVariableValue("other-variable", value, true));
        assertEquals(value + "\n\nUSE CATALOG `paimon-prod`;",
                StreamParkFlinkJobMigrationService.normalizeMigratedVariableValue("paimon-catalog", value, false));
    }

    @Test
    void keepsExistingUseCatalogWhenNormalizingPaimonCatalogVariable() {
        String value = "CREATE CATALOG paimon WITH ('type' = 'paimon');\nUSE CATALOG paimon;";

        assertEquals(
                value,
                StreamParkFlinkJobMigrationService.normalizeMigratedVariableValue("paimon-catalog", value, true));
    }

    private static StreamParkFlinkJobMigrationService service(FlinkJarResourceService resourceService) {
        return new StreamParkFlinkJobMigrationService(
                mock(JobMapper.class),
                mock(JobService.class),
                mock(FlinkClusterService.class),
                mock(TenantAccessService.class),
                mock(VariableService.class),
                mock(StreamParkSourceRepository.class),
                new ObjectMapper(),
                resourceService,
                mock(BuiltinPluginService.class),
                mock(StreamParkMigrationSourceService.class));
    }

    private static StreamParkSourceRepository.SourceJob sourceJob(String name, String tags, String mainClass) {
        StreamParkSourceRepository.SourceJob sourceJob = new StreamParkSourceRepository.SourceJob();
        sourceJob.setJobName(name);
        sourceJob.setTags(tags);
        sourceJob.setMainClass(mainClass);
        return sourceJob;
    }

    private static List<FlinkJarResource> platformResources() {
        return List.of(
                resource(1L, BuiltinResourceNames.PAIMON_ACTION_JAR_RESOURCE, BuiltinResourceNames.PAIMON_ACTION_JAR_VERSION),
                resource(2L, BuiltinResourceNames.PAIMON_FLINK_JAR_RESOURCE, BuiltinResourceNames.PAIMON_FLINK_JAR_VERSION),
                resource(3L, BuiltinResourceNames.PAIMON_FLINK_CDC_JAR_RESOURCE, BuiltinResourceNames.PAIMON_FLINK_CDC_JAR_VERSION),
                resource(4L, BuiltinResourceNames.MYSQL_CDC_JAR_RESOURCE, BuiltinResourceNames.FLINK_CDC_JAR_VERSION),
                resource(5L, BuiltinResourceNames.MYSQL_DRIVER_JAR_RESOURCE, BuiltinResourceNames.MYSQL_DRIVER_JAR_VERSION),
                resource(6L, BuiltinResourceNames.KAFKA_CONNECTOR_JAR_RESOURCE, BuiltinResourceNames.KAFKA_CONNECTOR_JAR_VERSION),
                resource(7L, BuiltinResourceNames.POSTGRES_CDC_JAR_RESOURCE, BuiltinResourceNames.FLINK_CDC_JAR_VERSION),
                resource(8L, BuiltinResourceNames.MONGODB_CDC_JAR_RESOURCE, BuiltinResourceNames.FLINK_CDC_JAR_VERSION),
                resource(9L, BuiltinResourceNames.SQLSERVER_CDC_JAR_RESOURCE, BuiltinResourceNames.FLINK_CDC_JAR_VERSION),
                resource(10L, BuiltinResourceNames.PAIMON_S3_JAR_RESOURCE, BuiltinResourceNames.PAIMON_S3_JAR_VERSION),
                resource(11L, BuiltinResourceNames.FLINK_HADOOP_JAR_RESOURCE, BuiltinResourceNames.FLINK_HADOOP_JAR_VERSION));
    }

    private static FlinkJarResource resource(Long id, String name, String version) {
        FlinkJarResource resource = new FlinkJarResource();
        resource.setId(id);
        resource.setResourceName(name);
        resource.setResourceVersion(version);
        return resource;
    }
}
