package com.rayflow.server.service.dependency;

import com.rayflow.server.config.properties.RayflowArtifactProperties;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class FlinkDependencyStorageTest {
    @Test void onlyAcceptsOwnWorkspaceManagedObjects() {
        var properties = new RayflowArtifactProperties(new RayflowArtifactProperties.S3("http://localhost:9000", null,
                "test-access", "test-secret", "artifacts", "lake", "us-east-1", true));
        var storage = new FlinkDependencyStorage(properties);
        assertEquals("flink-dependencies/42/flink-2.2.1/a.jar", storage.key(42, "s3://artifacts/flink-dependencies/42/flink-2.2.1/a.jar"));
        assertThrows(IllegalArgumentException.class, () -> storage.key(42, "s3://artifacts/flink-dependencies/43/a.jar"));
        assertThrows(IllegalArgumentException.class, () -> storage.key(42, "s3://other/flink-dependencies/42/a.jar"));
        assertThrows(IllegalArgumentException.class, () -> storage.key(42, "s3://artifacts/flink-jars/system/a.jar"));
        assertThrows(IllegalArgumentException.class, () -> storage.key(42, "s3://artifacts/flink-dependencies/42/../a.jar"));
    }
}
