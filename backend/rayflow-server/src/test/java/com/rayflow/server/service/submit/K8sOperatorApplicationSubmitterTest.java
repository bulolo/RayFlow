package com.rayflow.server.service.submit;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJob;
import io.fabric8.kubernetes.api.model.GenericKubernetesResource;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.LinkedHashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class K8sOperatorApplicationSubmitterTest {

    @Test
    void mapsFlinkImageVersionToOperatorEnum() {
        FlinkCluster cluster = new FlinkCluster();
        cluster.setFlinkVersion("2.2.1");
        cluster.setImage("flink:2.2.1");

        assertEquals("v2_2", K8sOperatorApplicationSubmitter.operatorFlinkVersion(cluster));
    }

    @Test
    void rejectsUnknownFlinkVersion() {
        FlinkCluster cluster = new FlinkCluster();
        cluster.setFlinkVersion("latest");

        assertThrows(BusinessException.class,
                () -> K8sOperatorApplicationSubmitter.operatorFlinkVersion(cluster));
    }

    @Test
    void mapsOperatorLifecycleAndFatalErrors() {
        assertEquals("RUNNING", K8sOperatorApplicationSubmitter.mapStatus("RUNNING", null, null, null));
        assertEquals("FINISHED", K8sOperatorApplicationSubmitter.mapStatus("FINISHED", null, null, null));
        assertEquals("FINISHED", K8sOperatorApplicationSubmitter.mapStatus(
                "FINISHED", "FAILED", "ERROR", "stale ValidationException"));
        assertEquals("SUSPENDED", K8sOperatorApplicationSubmitter.mapStatus(
                "SUSPENDED", "STABLE", "READY", null));
        assertEquals("FAILED", K8sOperatorApplicationSubmitter.mapStatus(
                "SUSPENDED", "FAILED", "ERROR", "ValidationException"));
        assertEquals("SUBMITTING", K8sOperatorApplicationSubmitter.mapStatus(null, null, null, null));
        assertEquals("FAILED", K8sOperatorApplicationSubmitter.mapStatus(
                null, "DEPLOYMENT_FAILED", null, "ImagePullBackOff"));
    }

    @Test
    void injectsOnlyFlink2CompatibleS3Options() {
        K8sOperatorApplicationSubmitter submitter = new K8sOperatorApplicationSubmitter(
                new ObjectMapper(), null, null);
        ReflectionTestUtils.setField(submitter, "artifactS3Endpoint", "http://rustfs:9000");
        ReflectionTestUtils.setField(submitter, "artifactS3AccessKey", "access");
        ReflectionTestUtils.setField(submitter, "artifactS3SecretKey", "secret");
        ReflectionTestUtils.setField(submitter, "artifactS3Region", "us-east-1");
        ReflectionTestUtils.setField(submitter, "artifactS3PathStyle", true);
        Map<String, Object> configuration = new LinkedHashMap<>();

        ReflectionTestUtils.invokeMethod(submitter, "appendArtifactS3Configuration", configuration);

        assertEquals("http://rustfs:9000", configuration.get("s3.endpoint"));
        assertEquals("us-east-1", configuration.get("s3.region"));
        assertFalse(configuration.keySet().stream().anyMatch(key -> key.startsWith("fs.s3a.")));
    }

    @Test
    void addsReadablePerJobCheckpointAndSavepointDirectories() {
        FlinkJob job = new FlinkJob();
        job.setId(4L);
        job.setJobName("Flink K8s SQL/Datagen Demo");
        FlinkCluster cluster = new FlinkCluster();
        cluster.setCheckpointDir("s3://rayflow-artifacts/checkpoints/k8s-app-dev/");
        cluster.setSavepointDir("s3://rayflow-artifacts/savepoints/k8s-app-dev");
        Map<String, Object> configuration = new LinkedHashMap<>();

        K8sOperatorApplicationSubmitter.appendJobStorageDirectories(configuration, job, cluster);

        assertEquals(
                "s3://rayflow-artifacts/checkpoints/k8s-app-dev/flink-k8s-sql-datagen-demo-j4",
                configuration.get("execution.checkpointing.dir"));
        assertEquals(
                "s3://rayflow-artifacts/savepoints/k8s-app-dev/flink-k8s-sql-datagen-demo-j4",
                configuration.get("execution.checkpointing.savepoint-dir"));
    }

    @Test
    void preservesExplicitJobStorageDirectoryOverrides() {
        FlinkJob job = new FlinkJob();
        job.setId(4L);
        job.setJobName("demo");
        FlinkCluster cluster = new FlinkCluster();
        cluster.setCheckpointDir("s3://cluster/checkpoints");
        cluster.setSavepointDir("s3://cluster/savepoints");
        Map<String, Object> configuration = new LinkedHashMap<>();
        configuration.put("execution.checkpointing.dir", "s3://custom/checkpoints");
        configuration.put("state.savepoints.dir", "s3://legacy/custom-savepoints");

        K8sOperatorApplicationSubmitter.appendJobStorageDirectories(configuration, job, cluster);

        assertEquals("s3://custom/checkpoints", configuration.get("execution.checkpointing.dir"));
        assertEquals("s3://legacy/custom-savepoints", configuration.get("state.savepoints.dir"));
        assertFalse(configuration.containsKey("execution.checkpointing.savepoint-dir"));
    }

    @Test
    void readsCompletedSavepointFromFlinkStateSnapshot() {
        GenericKubernetesResource snapshot = new GenericKubernetesResource();
        snapshot.setAdditionalProperty("status", Map.of(
                "state", "COMPLETED",
                "path", "s3://bucket/savepoints/demo-j4/savepoint-abcd",
                "triggerId", "trigger-1"));

        K8sOperatorApplicationSubmitter.OperatorSavepointStatus status =
                K8sOperatorApplicationSubmitter.savepointStatusFromStateSnapshot(snapshot);

        assertEquals("COMPLETED", status.status());
        assertEquals("s3://bucket/savepoints/demo-j4/savepoint-abcd", status.location());
    }

    @Test
    void matchesOnlyDeploymentsForTheExactRayFlowJob() {
        assertTrue(K8sOperatorApplicationSubmitter.deploymentNameBelongsToJob("orders-j4", 4L));
        assertTrue(K8sOperatorApplicationSubmitter.deploymentNameBelongsToJob("orders-j4-e19", 4L));
        assertFalse(K8sOperatorApplicationSubmitter.deploymentNameBelongsToJob("orders-j40-e19", 4L));
    }
}
