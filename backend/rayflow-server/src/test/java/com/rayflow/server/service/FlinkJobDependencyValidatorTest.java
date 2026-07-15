package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.model.constants.BuiltinResourceNames;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJarResource;
import com.rayflow.server.model.entity.FlinkJob;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class FlinkJobDependencyValidatorTest {

    @Test
    void rejectsSameNameWithWrongConnectorVersion() {
        FlinkJarResourceService resourceService = mock(FlinkJarResourceService.class);
        FlinkJob job = new FlinkJob();
        job.setJobType("JAR");
        job.setMainClass("org.apache.paimon.flink.action.FlinkActions");
        job.setJarUri("s3://rayflow-artifacts/flink-jars/system/paimon-flink-action-1.4.2.jar");
        job.setArgs("mysql_sync_database --warehouse s3://lakedata/rayflow-paimon");
        job.setTenantId(1L);
        job.setDependencyRefs("1,2,3,4");

        when(resourceService.resolveActiveResourcesForTenant("1,2,3,4", 1L)).thenReturn(List.of(
                resource(BuiltinResourceNames.PAIMON_FLINK_JAR_RESOURCE, BuiltinResourceNames.PAIMON_FLINK_JAR_VERSION),
                resource(BuiltinResourceNames.PAIMON_FLINK_CDC_JAR_RESOURCE, BuiltinResourceNames.PAIMON_FLINK_CDC_JAR_VERSION),
                resource(BuiltinResourceNames.MYSQL_CDC_JAR_RESOURCE, "3.5.0"),
                resource(BuiltinResourceNames.MYSQL_DRIVER_JAR_RESOURCE, BuiltinResourceNames.MYSQL_DRIVER_JAR_VERSION)));

        assertThrows(BusinessException.class, () -> new FlinkJobDependencyValidator(resourceService)
                .validate(job, BuiltinResourceNames.FLINK_VERSION));
    }

    @Test
    void managedExternalRuntimeOnlyDeduplicatesPlatformBaselineResources() {
        FlinkJarResourceService resourceService = mock(FlinkJarResourceService.class);
        FlinkJob job = new FlinkJob();
        job.setTenantId(1L);
        job.setDependencyRefs("1,2,3,4");
        FlinkJarResource platformLib = resource(
                BuiltinResourceNames.PAIMON_FLINK_JAR_RESOURCE,
                BuiltinResourceNames.PAIMON_FLINK_JAR_VERSION);
        platformLib.setResourceScope("PLATFORM");
        platformLib.setLoadTarget("FLINK_LIB");
        FlinkJarResource platformUserLib = resource("platform-user-lib", "1.0");
        platformUserLib.setResourceScope("PLATFORM");
        platformUserLib.setLoadTarget("USER_LIB");
        FlinkJarResource tenantLib = resource("tenant-lib", "1.0");
        tenantLib.setResourceScope("TENANT");
        tenantLib.setLoadTarget("FLINK_LIB");
        FlinkJarResource platformConnector = resource(
                BuiltinResourceNames.MYSQL_CDC_JAR_RESOURCE,
                BuiltinResourceNames.FLINK_CDC_JAR_VERSION);
        platformConnector.setResourceScope("PLATFORM");
        platformConnector.setLoadTarget("FLINK_LIB");
        when(resourceService.resolveActiveResourcesForTenant("1,2,3,4", 1L))
                .thenReturn(List.of(platformLib, platformUserLib, tenantLib, platformConnector));

        FlinkCluster cluster = builtinRuntime();
        cluster.setClusterName("external");
        cluster.setClusterScope("TENANT");

        List<FlinkJarResource> result = new FlinkJobDependencyValidator(resourceService)
                .validateStandaloneJobResources(job, cluster);

        assertEquals(List.of(platformUserLib, tenantLib, platformConnector), result);
    }

    @Test
    void externalRuntimeDistributesEveryDeclaredDependency() {
        FlinkJarResourceService resourceService = mock(FlinkJarResourceService.class);
        FlinkJob job = new FlinkJob();
        job.setTenantId(1L);
        job.setDependencyRefs("1");
        FlinkJarResource platformLib = resource(
                BuiltinResourceNames.MYSQL_CDC_JAR_RESOURCE,
                BuiltinResourceNames.FLINK_CDC_JAR_VERSION);
        platformLib.setResourceScope("PLATFORM");
        platformLib.setLoadTarget("FLINK_LIB");
        when(resourceService.resolveActiveResourcesForTenant("1", 1L)).thenReturn(List.of(platformLib));
        FlinkCluster cluster = builtinRuntime();
        cluster.setClusterName("external");
        cluster.setClusterScope("TENANT");
        cluster.setJarBaseline("UNKNOWN");

        assertEquals(List.of(platformLib), new FlinkJobDependencyValidator(resourceService)
                .validateStandaloneJobResources(job, cluster));
    }

    @Test
    void runtimeManagedStandaloneDistributesNoDeclaredDependencies() {
        FlinkJarResourceService resourceService = mock(FlinkJarResourceService.class);
        FlinkJob job = new FlinkJob();
        job.setTenantId(1L);
        job.setDependencyRefs("1");
        FlinkCluster cluster = builtinRuntime();
        cluster.setClusterName("external");
        cluster.setClusterScope("TENANT");
        cluster.setJarBaseline("RUNTIME_MANAGED");

        assertEquals(List.of(), new FlinkJobDependencyValidator(resourceService)
                .validateStandaloneJobResources(job, cluster));
    }

    @Test
    void managedRuntimeDoesNotRequireSelectedPaimonBaselineJar() {
        FlinkJarResourceService resourceService = mock(FlinkJarResourceService.class);
        FlinkJob job = new FlinkJob();
        job.setJobType("JAR");
        job.setMainClass("org.apache.paimon.flink.action.FlinkActions");
        job.setJarUri("s3://rayflow-artifacts/flink-jars/system/paimon-flink-action-1.4.2.jar");
        job.setArgs("mysql_sync_database --warehouse s3://lakedata/rayflow-paimon");
        job.setTenantId(1L);
        job.setDependencyRefs("2,3,4");

        FlinkJarResource paimonCdc = resource(
                BuiltinResourceNames.PAIMON_FLINK_CDC_JAR_RESOURCE,
                BuiltinResourceNames.PAIMON_FLINK_CDC_JAR_VERSION);
        FlinkJarResource mysqlCdc = resource(
                BuiltinResourceNames.MYSQL_CDC_JAR_RESOURCE,
                BuiltinResourceNames.FLINK_CDC_JAR_VERSION);
        FlinkJarResource mysqlDriver = resource(
                BuiltinResourceNames.MYSQL_DRIVER_JAR_RESOURCE,
                BuiltinResourceNames.MYSQL_DRIVER_JAR_VERSION);
        when(resourceService.resolveActiveResourcesForTenant("2,3,4", 1L))
                .thenReturn(List.of(paimonCdc, mysqlCdc, mysqlDriver));

        assertEquals(List.of(paimonCdc, mysqlCdc, mysqlDriver), new FlinkJobDependencyValidator(resourceService)
                .validateStandaloneJobResources(job, builtinRuntime()));
    }

    @Test
    void runtimeManagedStillRejectsUnsupportedPaimonAction() {
        FlinkJarResourceService resourceService = mock(FlinkJarResourceService.class);
        FlinkJob job = new FlinkJob();
        job.setJobType("JAR");
        job.setMainClass("org.apache.paimon.flink.action.FlinkActions");
        job.setJarUri("s3://rayflow-artifacts/flink-jars/system/paimon-flink-action-1.4.2.jar");
        job.setArgs("mysql_sync_unknown --warehouse s3://lakedata/rayflow-paimon");
        FlinkCluster cluster = builtinRuntime();
        cluster.setJarBaseline("RUNTIME_MANAGED");

        assertThrows(BusinessException.class, () -> new FlinkJobDependencyValidator(resourceService)
                .validateStandaloneJobResources(job, cluster));
    }

    private static FlinkCluster builtinRuntime() {
        FlinkCluster cluster = new FlinkCluster();
        cluster.setClusterName(BuiltinResourceNames.FLINK_RUNTIME);
        cluster.setClusterScope("PLATFORM");
        cluster.setFlinkVersion(BuiltinResourceNames.FLINK_VERSION);
        cluster.setJarBaseline("RAYFLOW_MANAGED");
        return cluster;
    }

    private static FlinkJarResource resource(String name, String version) {
        FlinkJarResource resource = new FlinkJarResource();
        resource.setResourceName(name);
        resource.setResourceVersion(version);
        resource.setCompatibleFlinkVersion(BuiltinResourceNames.FLINK_LINE);
        return resource;
    }
}
