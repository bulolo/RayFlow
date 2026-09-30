package com.rayflow.server.service.dependency;

import com.rayflow.server.config.properties.RayflowArtifactProperties;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class FlinkDependencyStorageTest {
    private FlinkDependencyStorage storage() {
        var properties = new RayflowArtifactProperties(new RayflowArtifactProperties.S3("http://localhost:9000", null,
                "test-access", "test-secret", "artifacts", "lake", "us-east-1", true));
        return new FlinkDependencyStorage(properties);
    }

    @Test
    void retainsReadAccessToLegacyResourcesAndPublishedCopies() {
        var storage = storage();
        for (String key : new String[]{
                "flink-dependencies/42/flink-2.2.1/a.jar", "flink-jars/system/a.jar",
                "flink-dependencies/platform/flink-2.2.x/a.jar", "flink-runtime/flink-2.2.x/a.jar",
                "flink-components/flink-2.2.x/a.jar"}) {
            assertEquals(key, storage.resourceKey(storage.resourceUri(key)));
        }
    }

    @Test
    void rejectsForeignBucketsAndInvalidPaths() {
        var storage = storage();
        for (String uri : new String[]{null, "s3://other/a.jar", "s3://artifacts-other/a.jar",
                "s3://artifacts/../a.jar", "s3://artifacts/a\\b.jar", "file:///tmp/a.jar"}) {
            assertThrows(IllegalArgumentException.class, () -> storage.resourceKey(uri));
        }
    }

    @Test
    void platformOperationsRejectLegacyAndPublishedObjectsBeforeAccessingStorage() {
        var storage = storage();
        for (String key : new String[]{"flink-dependencies/42/a.jar", "flink-jars/system/a.jar",
                "flink-runtime/flink-2.2.x/a.jar", "flink-components/flink-2.2.x/a.jar",
                "flink-dependencies/platform-other/a.jar"}) {
            String uri = storage.resourceUri(key);
            assertThrows(IllegalArgumentException.class, () -> storage.platformExists(uri));
            assertThrows(IllegalArgumentException.class, () -> storage.readPlatform(uri));
            assertThrows(IllegalArgumentException.class, () -> storage.deletePlatform(uri));
        }
    }

    @Test
    void fallsBackToLegacy221ManifestOnlyWhenCurrentManifestIsMissing() throws Exception {
        var storage = spy(storage());
        String current = storage.resourceUri("flink-runtime/flink-2.2.x/manifest.tsv");
        String legacy = storage.resourceUri("flink-runtime/flink-2.2.1/manifest.tsv");
        doReturn(-1L).when(storage).resourceSize(current);
        doReturn(6L).when(storage).resourceSize(legacy);
        doReturn(new ByteArrayInputStream("legacy".getBytes(StandardCharsets.UTF_8))).when(storage).readResource(legacy);
        assertEquals("legacy", storage.readRuntimeManifest("flink-2.2.x"));
        verify(storage, never()).readResource(current);
    }

    @Test
    void prefersCurrentManifestWithoutLookingUpLegacyManifest() throws Exception {
        var storage = spy(storage());
        String current = storage.resourceUri("flink-runtime/flink-2.2.x/manifest.tsv");
        String legacy = storage.resourceUri("flink-runtime/flink-2.2.1/manifest.tsv");
        doReturn(7L).when(storage).resourceSize(current);
        doReturn(new ByteArrayInputStream("current".getBytes(StandardCharsets.UTF_8))).when(storage).readResource(current);
        assertEquals("current", storage.readRuntimeManifest("flink-2.2.x"));
        verify(storage, never()).resourceSize(legacy);
    }

    @Test
    void doesNotRead221ManifestForOtherVersionLines() throws Exception {
        var storage = spy(storage());
        String current = storage.resourceUri("flink-runtime/flink-2.3.x/manifest.tsv");
        String legacy = storage.resourceUri("flink-runtime/flink-2.2.1/manifest.tsv");
        doReturn(-1L).when(storage).resourceSize(current);
        assertNull(storage.readRuntimeManifest("flink-2.3.x"));
        verify(storage, never()).readResource(anyString());
        verify(storage, never()).resourceSize(legacy);
    }

    @Test
    void enforcesManifestSizeLimit() throws Exception {
        var storage = spy(storage());
        String current = storage.resourceUri("flink-runtime/flink-2.2.x/manifest.tsv");
        doReturn(65537L).when(storage).resourceSize(current);
        doReturn(new ByteArrayInputStream(new byte[65537])).when(storage).readResource(current);
        assertThrows(IllegalStateException.class, () -> storage.readRuntimeManifest("flink-2.2.x"));
    }

    @Test
    void distinguishesMissingManifestFromStorageFailure() throws Exception {
        var storage = spy(storage());
        doReturn(null).when(storage).readRuntimeManifest("flink-2.2.x");
        assertEquals("UNPUBLISHED", storage.runtimeStatus("flink-2.2.x"));
        doReturn("manifest").when(storage).readRuntimeManifest("flink-2.2.x");
        assertEquals("PUBLISHED", storage.runtimeStatus("flink-2.2.x"));
        doThrow(new IOException("unavailable")).when(storage).readRuntimeManifest("flink-2.2.x");
        assertEquals("UNAVAILABLE", storage.runtimeStatus("flink-2.2.x"));
    }
}
