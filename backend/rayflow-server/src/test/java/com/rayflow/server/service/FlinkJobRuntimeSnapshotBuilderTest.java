package com.rayflow.server.service;

import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.FlinkJobVersion;
import com.rayflow.server.model.enums.PublishStatus;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

class FlinkJobRuntimeSnapshotBuilderTest {

    private final FlinkJobRuntimeSnapshotBuilder builder =
            new FlinkJobRuntimeSnapshotBuilder(null, null, null, null, null);

    @Test
    void pinsK8sRuntimeImageToPublishedDigest() {
        FlinkJob runtimeJob = new FlinkJob();
        runtimeJob.setJobType("JAR");
        FlinkCluster cluster = new FlinkCluster();
        cluster.setClusterType("kubernetes");
        cluster.setDeploymentMode("application");
        FlinkJobVersion version = new FlinkJobVersion();
        version.setImagePublishStatus(PublishStatus.PUBLISHED.value());
        version.setImageUri("registry.example.com/rayflow/flink-job-91:v1-b-ac0c12209f0c");
        version.setImageDigest("sha256:abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd");

        builder.prepareK8sApplicationRuntimeJob(runtimeJob, cluster, version);

        assertEquals(
                "registry.example.com/rayflow/flink-job-91@sha256:abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd",
                runtimeJob.getApplicationImage());
    }

    @Test
    void keepsHistoricalTagWhenDigestWasNotRecorded() {
        FlinkJob runtimeJob = new FlinkJob();
        runtimeJob.setJobType("JAR");
        FlinkCluster cluster = new FlinkCluster();
        cluster.setClusterType("kubernetes");
        cluster.setDeploymentMode("application");
        FlinkJobVersion version = new FlinkJobVersion();
        version.setImagePublishStatus(PublishStatus.PUBLISHED.value());
        version.setImageUri("registry.example.com/rayflow/legacy-job:v1");

        builder.prepareK8sApplicationRuntimeJob(runtimeJob, cluster, version);

        assertEquals("registry.example.com/rayflow/legacy-job:v1", runtimeJob.getApplicationImage());
    }
}
