package com.rayflow.server.service.submit;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.config.properties.RayflowArtifactProperties;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.Job;
import io.fabric8.kubernetes.api.model.GenericKubernetesResource;
import io.fabric8.kubernetes.api.model.ObjectMeta;
import io.fabric8.kubernetes.api.model.ContainerStateBuilder;
import io.fabric8.kubernetes.api.model.ContainerStatusBuilder;
import io.fabric8.kubernetes.api.model.PodBuilder;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class K8sOperatorApplicationSubmitterTest {

    @Test
    void detectsOomInCurrentAndPreviousMainContainerState() {
        var oomState = new ContainerStateBuilder().withNewTerminated()
                .withReason("OOMKilled").withFinishedAt("2026-11-30T07:32:05Z").endTerminated().build();
        var main = new ContainerStatusBuilder().withName("flink-main-container")
                .withState(new ContainerStateBuilder().withNewRunning().endRunning().build())
                .withLastState(oomState).build();
        var sidecar = new ContainerStatusBuilder().withName("sidecar").withLastState(oomState).build();
        var recovered = new PodBuilder().withNewMetadata().withName("jobmanager").endMetadata()
                .withNewStatus().withContainerStatuses(main, sidecar).endStatus().build();
        var terminated = new PodBuilder(recovered).editStatus()
                .withContainerStatuses(new ContainerStatusBuilder(main).withState(oomState).withLastState(null).build())
                .endStatus().build();
        var expected = List.of(new K8sOperatorApplicationSubmitter.JobManagerOom(
                "jobmanager", Instant.parse("2026-11-30T07:32:05Z")));

        assertEquals(expected, K8sOperatorApplicationSubmitter.jobManagerOoms(recovered).toList());
        assertEquals(expected, K8sOperatorApplicationSubmitter.jobManagerOoms(terminated).toList());
    }

    @Test
    void reportsOnlyMainContainerRestartsAndKeepsJobManagerOomSeparate() {
        var terminated = new ContainerStateBuilder().withNewTerminated()
                .withReason("Error").withFinishedAt("2026-11-30T07:32:05Z").endTerminated().build();
        var main = new ContainerStatusBuilder().withName("flink-main-container")
                .withRestartCount(2).withLastState(terminated).build();
        var sidecar = new ContainerStatusBuilder(main).withName("sidecar").build();
        var taskManager = new PodBuilder().withNewMetadata().withName("taskmanager-pod")
                .addToLabels("component", "taskmanager").endMetadata()
                .withNewStatus().withContainerStatuses(main, sidecar).endStatus().build();
        assertEquals(List.of(new K8sOperatorApplicationSubmitter.PodRestart("taskmanager-pod", "taskmanager", 2,
                "Error", Instant.parse("2026-11-30T07:32:05Z"))),
                K8sOperatorApplicationSubmitter.podRestarts(taskManager).toList());

        var unrestarted = new PodBuilder(taskManager).editStatus()
                .withContainerStatuses(new ContainerStatusBuilder(main).withRestartCount(0).build(), sidecar)
                .endStatus().build();
        assertTrue(K8sOperatorApplicationSubmitter.podRestarts(unrestarted).toList().isEmpty());

        var oom = new ContainerStatusBuilder(main).editLastState().editTerminated().withReason("OOMKilled")
                .endTerminated().endLastState().build();
        var jobManager = new PodBuilder(taskManager).editMetadata().addToLabels("component", "jobmanager").endMetadata()
                .editStatus().withContainerStatuses(oom).endStatus().build();
        assertTrue(K8sOperatorApplicationSubmitter.podRestarts(jobManager).toList().isEmpty());
        assertEquals(1, K8sOperatorApplicationSubmitter.jobManagerOoms(jobManager).count());
    }

    @Test
    void mapsFlinkImageVersionToOperatorEnum() {
        FlinkCluster cluster = new FlinkCluster();
        cluster.setFlinkVersion("2.2.1");
        cluster.setImage("flink:2.2.1");

        assertEquals("v2_2", K8sOperatorJobPolicy.operatorFlinkVersion(cluster));
    }

    @Test
    void rejectsUnknownFlinkVersion() {
        FlinkCluster cluster = new FlinkCluster();
        cluster.setFlinkVersion("latest");

        assertThrows(BusinessException.class,
                () -> K8sOperatorJobPolicy.operatorFlinkVersion(cluster));
    }

    @Test
    void mapsOperatorLifecycleAndFatalErrors() {
        assertEquals("RUNNING", K8sOperatorJobPolicy.mapStatus("RUNNING", null, null, null));
        assertEquals("FINISHED", K8sOperatorJobPolicy.mapStatus("FINISHED", null, null, null));
        assertEquals("FINISHED", K8sOperatorJobPolicy.mapStatus(
                "FINISHED", "FAILED", "ERROR", "stale ValidationException"));
        assertEquals("SUSPENDED", K8sOperatorJobPolicy.mapStatus(
                "SUSPENDED", "STABLE", "READY", null));
        assertEquals("FAILED", K8sOperatorJobPolicy.mapStatus(
                "SUSPENDED", "FAILED", "ERROR", "ValidationException"));
        assertEquals("SUBMITTING", K8sOperatorJobPolicy.mapStatus(null, null, null, null));
        assertEquals("FAILED", K8sOperatorJobPolicy.mapStatus(
                null, "DEPLOYMENT_FAILED", null, "ImagePullBackOff"));
    }

    @Test
    @SuppressWarnings("unchecked")
    void injectsOnlyFlink2CompatibleS3Options() throws Exception {
        ObjectMapper objectMapper = new ObjectMapper();
        K8sFlinkDeploymentManifestBuilder builder = new K8sFlinkDeploymentManifestBuilder(
                objectMapper,
                new RayflowArtifactProperties(new RayflowArtifactProperties.S3(
                        "http://rustfs:9000",
                        "http://rustfs:9000",
                        "access",
                        "secret",
                        "rayflow-artifacts",
                        "rayflow-lake",
                        "us-east-1",
                        true)));
        Job job = new Job();
        job.setId(9L);
        job.setJobName("demo");
        job.setApplicationImage("registry/rayflow/demo:1");
        job.setJarUri("local:///opt/flink/usrlib/job.jar");
        job.setMainClass("com.example.Main");
        FlinkCluster cluster = new FlinkCluster();
        cluster.setFlinkVersion("2.2.1");

        Map<String, Object> manifest = objectMapper.readValue(
                builder.build(job, cluster, "default", "demo-j9", null),
                Map.class);
        Map<String, Object> spec = (Map<String, Object>) manifest.get("spec");
        Map<String, Object> configuration = (Map<String, Object>) spec.get("flinkConfiguration");

        assertEquals("http://rustfs:9000", configuration.get("s3.endpoint"));
        assertEquals("us-east-1", configuration.get("s3.region"));
        assertFalse(configuration.keySet().stream().anyMatch(key -> key.startsWith("fs.s3a.")));
    }

    @Test
    @SuppressWarnings("unchecked")
    void emitsOperatorComponentResourcesForJobAndTaskManagers() throws Exception {
        ObjectMapper objectMapper = new ObjectMapper();
        K8sFlinkDeploymentManifestBuilder builder = new K8sFlinkDeploymentManifestBuilder(
                objectMapper,
                new RayflowArtifactProperties(null));
        Job job = new Job();
        job.setId(9L);
        job.setJobName("demo");
        job.setApplicationImage("registry/rayflow/demo:1");
        job.setJarUri("local:///opt/flink/usrlib/job.jar");
        job.setMainClass("com.example.Main");
        job.setJobManagerMemory("2048Mi");
        job.setJobManagerCpu(0.5d);
        job.setTaskManagerMemory("1Gi");
        job.setTaskManagerCpu(2.0d);
        FlinkCluster cluster = new FlinkCluster();
        cluster.setFlinkVersion("2.2.1");

        Map<String, Object> manifest = objectMapper.readValue(
                builder.build(job, cluster, "default", "demo-j9", null),
                Map.class);
        Map<String, Object> spec = (Map<String, Object>) manifest.get("spec");
        Map<String, Object> jobManager = (Map<String, Object>) spec.get("jobManager");
        Map<String, Object> taskManager = (Map<String, Object>) spec.get("taskManager");

        assertEquals(Map.of("cpu", 0.5d, "memory", "2048Mi"), jobManager.get("resource"));
        assertEquals(Map.of("cpu", 2.0d, "memory", "1Gi"), taskManager.get("resource"));
        assertFalse(jobManager.containsKey("resources"));
        assertFalse(taskManager.containsKey("resources"));
        assertFalse(jobManager.containsKey("podTemplate"));
        assertFalse(taskManager.containsKey("podTemplate"));
    }

    @Test
    @SuppressWarnings("unchecked")
    void keepsCpuLimitFactorsInFlinkConfiguration() throws Exception {
        ObjectMapper objectMapper = new ObjectMapper();
        K8sFlinkDeploymentManifestBuilder builder = new K8sFlinkDeploymentManifestBuilder(
                objectMapper,
                new RayflowArtifactProperties(null));
        Job job = new Job();
        job.setId(42L);
        job.setJobName("k8s-sql-batch-demo");
        job.setApplicationImage("registry/rayflow/k8s-sql-batch-demo:1");
        job.setJarUri("local:///opt/flink/usrlib/rayflow-sql-runner.jar");
        job.setMainClass("com.rayflow.flink.sqlrunner.RayFlowSqlRunner");
        job.setFlinkConfig("""
                {
                  "pipeline.name": "copied-source-job",
                  "kubernetes.jobmanager.cpu.limit-factor": "10",
                  "kubernetes.taskmanager.cpu.limit-factor": "2"
                }
                """);
        job.setJobManagerMemory("1024Mi");
        job.setJobManagerCpu(0.1d);
        job.setTaskManagerMemory("1024Mi");
        job.setTaskManagerCpu(1.0d);
        FlinkCluster cluster = new FlinkCluster();
        cluster.setFlinkVersion("2.2.1");

        Map<String, Object> manifest = objectMapper.readValue(
                builder.build(job, cluster, "default", "k8s-sql-batch-demo-j42", null),
                Map.class);
        Map<String, Object> spec = (Map<String, Object>) manifest.get("spec");
        Map<String, Object> jobManager = (Map<String, Object>) spec.get("jobManager");
        Map<String, Object> taskManager = (Map<String, Object>) spec.get("taskManager");
        Map<String, Object> configuration = (Map<String, Object>) spec.get("flinkConfiguration");

        assertEquals("k8s-sql-batch-demo", configuration.get("pipeline.name"));
        assertEquals("10", configuration.get("kubernetes.jobmanager.cpu.limit-factor"));
        assertEquals("2", configuration.get("kubernetes.taskmanager.cpu.limit-factor"));
        assertEquals(Map.of("cpu", 0.1d, "memory", "1024Mi"), jobManager.get("resource"));
        assertEquals(Map.of("cpu", 1.0d, "memory", "1024Mi"), taskManager.get("resource"));
    }

    @Test
    void rejectsNonKubernetesMemoryQuantity() {
        ObjectMapper objectMapper = new ObjectMapper();
        K8sFlinkDeploymentManifestBuilder builder = new K8sFlinkDeploymentManifestBuilder(
                objectMapper,
                new RayflowArtifactProperties(null));
        Job job = new Job();
        job.setId(9L);
        job.setJobName("demo");
        job.setApplicationImage("registry/rayflow/demo:1");
        job.setJarUri("local:///opt/flink/usrlib/job.jar");
        job.setMainClass("com.example.Main");
        job.setJobManagerMemory("1024m");
        FlinkCluster cluster = new FlinkCluster();
        cluster.setFlinkVersion("2.2.1");

        BusinessException exception = assertThrows(BusinessException.class,
                () -> builder.build(job, cluster, "default", "demo-j9", null));

        assertTrue(exception.getMessage().contains("1024Mi"));
    }

    @Test
    void addsReadablePerJobCheckpointAndSavepointDirectories() {
        Job job = new Job();
        job.setId(4L);
        job.setJobName("Flink K8s SQL/Datagen Demo");
        FlinkCluster cluster = new FlinkCluster();
        cluster.setCheckpointDir("s3://rayflow-artifacts/checkpoints/k8s/");
        cluster.setSavepointDir("s3://rayflow-artifacts/savepoints/k8s");
        Map<String, Object> configuration = new LinkedHashMap<>();

        K8sOperatorJobPolicy.appendJobStorageDirectories(configuration, job, cluster);

        assertEquals(
                "s3://rayflow-artifacts/checkpoints/k8s/flink-k8s-sql-datagen-demo-j4",
                configuration.get("execution.checkpointing.dir"));
        assertEquals(
                "s3://rayflow-artifacts/savepoints/k8s/flink-k8s-sql-datagen-demo-j4",
                configuration.get("execution.checkpointing.savepoint-dir"));
    }

    @Test
    void preservesPvcFileUriWhenAddingPerJobStorageDirectory() {
        Job job = new Job();
        job.setId(90L);
        job.setJobName("dwd-wms-sku-prodcatalog");

        assertEquals(
                "file:///tmp/points/checkpoints/dwd-wms-sku-prodcatalog-j90",
                K8sOperatorJobPolicy.jobStorageDirectory("file:///tmp/points/checkpoints", job));
        assertEquals(
                "file:///tmp/points/savepoints/dwd-wms-sku-prodcatalog-j90",
                K8sOperatorJobPolicy.jobStorageDirectory("file:///tmp/points/savepoints/", job));
    }

    @Test
    void preservesExplicitJobStorageDirectoryOverrides() {
        Job job = new Job();
        job.setId(4L);
        job.setJobName("demo");
        FlinkCluster cluster = new FlinkCluster();
        cluster.setCheckpointDir("s3://cluster/checkpoints");
        cluster.setSavepointDir("s3://cluster/savepoints");
        Map<String, Object> configuration = new LinkedHashMap<>();
        configuration.put("execution.checkpointing.dir", "s3://custom/checkpoints");
        configuration.put("execution.checkpointing.savepoint-dir", "s3://custom/savepoints");

        K8sOperatorJobPolicy.appendJobStorageDirectories(configuration, job, cluster);

        assertEquals("s3://custom/checkpoints", configuration.get("execution.checkpointing.dir"));
        assertEquals(
                "s3://custom/savepoints",
                configuration.get("execution.checkpointing.savepoint-dir"));
    }

    @Test
    void readsCompletedSavepointFromFlinkStateSnapshot() {
        GenericKubernetesResource snapshot = new GenericKubernetesResource();
        snapshot.setMetadata(new ObjectMeta());
        snapshot.setAdditionalProperty("status", Map.of(
                "state", "COMPLETED",
                "path", "s3://bucket/savepoints/demo-j4/savepoint-abcd",
                "triggerId", "trigger-1"));

        K8sOperatorSavepointService.OperatorSavepointStatus status =
                K8sOperatorSavepointService.savepointStatusFromStateSnapshot(snapshot);

        assertEquals("COMPLETED", status.status());
        assertEquals("s3://bucket/savepoints/demo-j4/savepoint-abcd", status.location());
    }

    @Test
    void ignoresStateSnapshotsCreatedBeforeTheCurrentTrigger() {
        GenericKubernetesResource snapshot = new GenericKubernetesResource();
        snapshot.setMetadata(new ObjectMeta());
        snapshot.getMetadata().setCreationTimestamp("2026-08-13T03:00:00Z");

        assertFalse(K8sOperatorSavepointService.createdAfterTrigger(snapshot, "1786590001000"));
        assertTrue(K8sOperatorSavepointService.createdAfterTrigger(snapshot, "1786589999000"));
    }

    @Test
    void matchesOnlyDeploymentsForTheExactRayFlowJob() {
        assertTrue(K8sOperatorJobPolicy.deploymentNameBelongsToJob("orders-j4", 4L));
        assertTrue(K8sOperatorJobPolicy.deploymentNameBelongsToJob("orders-j4-e19", 4L));
        assertFalse(K8sOperatorJobPolicy.deploymentNameBelongsToJob("orders-j40-e19", 4L));
    }
}
