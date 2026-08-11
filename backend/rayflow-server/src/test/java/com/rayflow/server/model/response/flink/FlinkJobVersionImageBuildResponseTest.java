package com.rayflow.server.model.response.flink;

import com.rayflow.server.model.entity.FlinkJobVersion;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

class FlinkJobVersionImageBuildResponseTest {

    @Test
    void mapsImageBuildFieldsWithoutVersionSnapshot() {
        FlinkJobVersion version = new FlinkJobVersion();
        version.setId(12L);
        version.setVersionNo(3);
        version.setVersionName("V3");
        version.setImageUri("registry.example/rayflow/job:v3");
        version.setImageDigest("sha256:abc");
        version.setImagePublishStatus("PUBLISHED");
        version.setImagePublishLog("done");
        version.setImageBuildTaskId("task-12");

        FlinkJobVersionImageBuildResponse response = FlinkJobVersionImageBuildResponse.from(version);

        assertEquals(12L, response.getVersionId());
        assertEquals(3, response.getVersionNo());
        assertEquals("V3", response.getVersionName());
        assertEquals("registry.example/rayflow/job:v3", response.getImageUri());
        assertEquals("sha256:abc", response.getImageDigest());
        assertEquals("PUBLISHED", response.getImagePublishStatus());
        assertEquals("done", response.getImagePublishLog());
        assertEquals("task-12", response.getImageBuildTaskId());
    }
}
