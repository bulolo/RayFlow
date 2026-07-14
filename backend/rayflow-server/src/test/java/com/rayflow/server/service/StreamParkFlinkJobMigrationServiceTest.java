package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.mapper.FlinkJobMapper;
import com.rayflow.server.model.entity.FlinkJarResource;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class StreamParkFlinkJobMigrationServiceTest {

    @Test
    void selectsPaimonActionResourceForCdcJarJob() {
        FlinkJarResourceService resourceService = mock(FlinkJarResourceService.class);
        FlinkJarResource resource = new FlinkJarResource();
        resource.setId(1L);
        when(resourceService.getOne(any())).thenReturn(resource);
        StreamParkFlinkJobMigrationService service = service(resourceService);
        StreamParkSourceRepository.SourceJob sourceJob = sourceJob(
                "paimon-mysql-cdc-user",
                "cdc,stream",
                " org.apache.paimon.flink.action.FlinkActions ");

        String dependencyRefs = service.resolveDependencyRefsForMigration(sourceJob, false, "7");

        assertEquals("7,1", dependencyRefs);
    }

    @Test
    void preservesDependenciesForNonCdcJarJob() {
        FlinkJarResourceService resourceService = mock(FlinkJarResourceService.class);
        StreamParkFlinkJobMigrationService service = service(resourceService);
        StreamParkSourceRepository.SourceJob sourceJob = sourceJob(
                "remove-orphan-files-jar",
                "test,batch",
                "org.apache.paimon.flink.action.FlinkActions");

        String dependencyRefs = service.resolveDependencyRefsForMigration(sourceJob, false, "7");

        assertEquals("7", dependencyRefs);
        verify(resourceService, never()).getOne(any());
    }

    @Test
    void rewritesLegacyWarehouseOnlyForPaimonCatalogVariable() {
        String value = "'warehouse' = 's3://lakedata/paimon',";

        assertEquals(
                "'warehouse' = 's3://lakedata/rayflow-paimon',",
                StreamParkFlinkJobMigrationService.normalizeMigratedVariableValue("paimon-catalog", value));
        assertEquals(
                "'warehouse' = 's3://lakedata/rayflow-paimon',",
                StreamParkFlinkJobMigrationService.normalizeMigratedVariableValue("paimon-prod-catalog", value));
        assertEquals(
                value,
                StreamParkFlinkJobMigrationService.normalizeMigratedVariableValue("other-variable", value));
    }

    private static StreamParkFlinkJobMigrationService service(FlinkJarResourceService resourceService) {
        return new StreamParkFlinkJobMigrationService(
                mock(FlinkJobMapper.class),
                mock(FlinkClusterService.class),
                mock(TenantAccessService.class),
                mock(VariableService.class),
                mock(StreamParkSourceRepository.class),
                new ObjectMapper(),
                resourceService);
    }

    private static StreamParkSourceRepository.SourceJob sourceJob(String name, String tags, String mainClass) {
        StreamParkSourceRepository.SourceJob sourceJob = new StreamParkSourceRepository.SourceJob();
        sourceJob.setJobName(name);
        sourceJob.setTags(tags);
        sourceJob.setMainClass(mainClass);
        return sourceJob;
    }
}
