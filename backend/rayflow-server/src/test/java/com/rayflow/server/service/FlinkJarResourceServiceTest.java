package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.model.entity.FlinkJarResource;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;

import java.io.ByteArrayOutputStream;
import java.util.jar.JarEntry;
import java.util.jar.JarOutputStream;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class FlinkJarResourceServiceTest {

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
