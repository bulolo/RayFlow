package com.rayflow.server.service;

import com.baomidou.mybatisplus.extension.conditions.query.LambdaQueryChainWrapper;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.config.properties.RayflowArtifactProperties;
import com.rayflow.server.model.entity.FlinkJarResource;
import com.rayflow.server.model.entity.Tenant;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;

import java.io.ByteArrayOutputStream;
import java.util.jar.JarEntry;
import java.util.jar.JarOutputStream;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.*;

class FlinkJarResourceServiceTest {

    @Test
    @SuppressWarnings("unchecked")
    void resolvesRegisteredAndWorkspaceOwnedLegacyMainJars() {
        String uri = "s3://artifacts/flink-jars/beta/demo.jar";
        Tenant tenant = new Tenant();
        tenant.setTenantSlug("beta");
        TenantService tenants = mock(TenantService.class);
        when(tenants.getRequiredById(5L)).thenReturn(tenant);
        var properties = new RayflowArtifactProperties(
                new RayflowArtifactProperties.S3(null, null, null, null, "artifacts", null, null, true));
        var service = spy(new FlinkJarResourceService(null, tenants, null, null, properties, new ObjectMapper()));
        LambdaQueryChainWrapper<FlinkJarResource> query = mock(LambdaQueryChainWrapper.class, RETURNS_SELF);
        doReturn(query).when(service).lambdaQuery();
        doReturn(query).when(query).eq(any(), any());
        doReturn(query).when(query).and(any());
        doReturn(query).when(query).last(anyString());
        doReturn(query).when(query).apply(anyString(), any());
        doReturn(query).when(query).orderByAsc(any(com.baomidou.mybatisplus.core.toolkit.support.SFunction.class));

        assertEquals(uri, service.resolveRestMainJarUri(uri, 5L));
        assertThrows(BusinessException.class,
                () -> service.resolveRestMainJarUri("s3://artifacts/flink-jars/alpha/demo.jar", 5L));
        when(query.exists()).thenReturn(true);
        assertThrows(BusinessException.class, () -> service.resolveRestMainJarUri(uri, 5L));

        FlinkJarResource registered = new FlinkJarResource();
        String shared = "s3://artifacts/shared/demo.jar";
        registered.setStorageUri(shared);
        when(query.one()).thenReturn(registered);
        assertEquals(shared, service.resolveRestMainJarUri(shared, 5L));

        String foreign = "s3://artifacts/flink-jars/alpha/demo.jar";
        registered.setResourceScope("TENANT");
        registered.setStorageUri(foreign);
        assertThrows(BusinessException.class, () -> service.resolveRestMainJarUri(foreign, 5L));

        String legacy = "s3://artifacts/flink-jars/system/paimon-flink-action-1.4.2.jar";
        registered.setResourceScope("PLATFORM");
        registered.setStorageUri("s3://artifacts/flink-components/canonical.jar");
        when(query.exists()).thenReturn(false);
        when(query.one()).thenReturn(null, registered);
        assertEquals(registered.getStorageUri(), service.resolveRestMainJarUri(legacy, 5L));
    }

    @Test
    void matchesExactMinorAndMajorCompatibilityRanges() {
        assertTrue(FlinkJarResourceService.isCompatibleFlinkVersion("2.2", "2.2.1"));
        assertTrue(FlinkJarResourceService.isCompatibleFlinkVersion("2.x", "2.2.1"));
        assertTrue(FlinkJarResourceService.isCompatibleFlinkVersion("2.2.1", "2.2.1"));
        assertFalse(FlinkJarResourceService.isCompatibleFlinkVersion("2.1", "2.2.1"));
        assertFalse(FlinkJarResourceService.isCompatibleFlinkVersion("", "2.2.1"));
    }

    @Test
    void validatesJarArchiveStructure() throws Exception {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (JarOutputStream jar = new JarOutputStream(bytes)) {
            jar.putNextEntry(new JarEntry("example/Main.class"));
            jar.write(new byte[]{0x01, 0x02});
            jar.closeEntry();
        }
        MockMultipartFile valid = new MockMultipartFile("file", "example.jar",
                "application/java-archive", bytes.toByteArray());
        MockMultipartFile invalid = new MockMultipartFile("file", "broken.jar",
                "application/java-archive", "not-a-jar".getBytes());

        assertDoesNotThrow(() -> FlinkJarResourceService.validateJarArchive(valid));
        assertThrows(BusinessException.class, () -> FlinkJarResourceService.validateJarArchive(invalid));
    }

    @Test
    void detectsJarReferencesInPublishedVersionSnapshots() {
        FlinkJarResource resource = new FlinkJarResource();
        resource.setId(42L);
        resource.setStorageUri("s3://rayflow-artifacts/flink-jars/test/demo.jar");
        ObjectMapper objectMapper = new ObjectMapper();

        assertTrue(FlinkJarResourceService.snapshotReferencesResource(
                "{\"dependencyRefs\":\"7,42\"}", resource, objectMapper));
        assertTrue(FlinkJarResourceService.snapshotReferencesResource(
                "{\"jarUri\":\"s3://rayflow-artifacts/flink-jars/test/demo.jar\"}", resource, objectMapper));
        assertFalse(FlinkJarResourceService.snapshotReferencesResource(
                "{\"dependencyRefs\":\"7,420\"}", resource, objectMapper));
    }
}
