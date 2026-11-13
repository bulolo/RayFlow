package com.rayflow.server.service;

import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobVersion;
import com.rayflow.server.model.enums.PublishStatus;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class JobRuntimeSnapshotBuilderTest {

    private final VariableService variableService = mock(VariableService.class);
    private final JobRuntimeSnapshotBuilder builder =
            new JobRuntimeSnapshotBuilder(variableService, null, null, null, null);

    @Test
    void pinsK8sRuntimeImageToPublishedDigest() {
        Job runtimeJob = new Job();
        runtimeJob.setJobType("JAR");
        FlinkCluster cluster = new FlinkCluster();
        cluster.setClusterType("kubernetes");
        cluster.setDeploymentMode("application");
        JobVersion version = new JobVersion();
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
        Job runtimeJob = new Job();
        runtimeJob.setJobType("JAR");
        FlinkCluster cluster = new FlinkCluster();
        cluster.setClusterType("kubernetes");
        cluster.setDeploymentMode("application");
        JobVersion version = new JobVersion();
        version.setImagePublishStatus(PublishStatus.PUBLISHED.value());
        version.setImageUri("registry.example.com/rayflow/legacy-job:v1");

        builder.prepareK8sApplicationRuntimeJob(runtimeJob, cluster, version);

        assertEquals("registry.example.com/rayflow/legacy-job:v1", runtimeJob.getApplicationImage());
    }

    @Test
    void keepsShellServerAndWorkingDirectoryInRuntimeCopy() {
        Job shellJob = new Job();
        shellJob.setId(21L);
        shellJob.setJobType("SHELL");
        shellJob.setServerConnectionId(9L);
        shellJob.setShellWorkingDirectory("/opt/rayflow");
        shellJob.setContent("hostname");
        shellJob.setAlertRecipients("owner-a,owner-b");
        shellJob.setArgs("--flag");
        shellJob.setTenantId(1L);
        when(variableService.renderText(anyString(), any(), anyMap(), anyBoolean()))
                .thenAnswer(invocation -> invocation.getArgument(0));

        Job runtimeJob = builder.copyJobForRuntime(shellJob, java.util.Map.of());

        assertEquals(9L, runtimeJob.getServerConnectionId());
        assertEquals("/opt/rayflow", runtimeJob.getShellWorkingDirectory());
        assertEquals("hostname", runtimeJob.getContent());
        assertEquals("owner-a,owner-b", runtimeJob.getAlertRecipients());
    }
}
