package com.rayflow.server.service.submit;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class K8sFlinkDeploymentManifestBuilderTest {
    @Test
    void sessionManifestHasRuntimeOwnershipButNoApplicationJob() throws Exception {
        var mapper = new com.fasterxml.jackson.databind.ObjectMapper();
        var properties = new com.rayflow.server.config.properties.RayflowArtifactProperties(null);
        var builder = new K8sFlinkDeploymentManifestBuilder(mapper, properties);
        var cluster = new com.rayflow.server.model.entity.FlinkCluster();
        cluster.setId(10L);
        cluster.setTenantId(20L);
        cluster.setNamespaceName("test");
        cluster.setImage("flink:2.2.1");
        cluster.setFlinkVersion("2.2.1");
        cluster.setDefaultTaskSlots(2);
        cluster.setFlinkConfig("{\"jobmanager.memory.off-heap.size\":\"256m\",\"restart-strategy.type\":\"fixed-delay\"}");
        cluster.setDefaultJobManagerMemory("1024Mi");
        cluster.setDefaultTaskManagerMemory("2048Mi");
        cluster.setDefaultJobManagerCpu(1d);
        cluster.setDefaultTaskManagerCpu(2d);
        cluster.setCheckpointDir("s3://state/checkpoints");
        cluster.setServiceExposureType("NODE_PORT");
        var manifest = mapper.readTree(builder.buildSession(cluster, K8sSessionRuntimeService.deploymentName(cluster)));
        org.junit.jupiter.api.Assertions.assertFalse(manifest.path("spec").path("flinkConfiguration").has("slotmanager.number-of-slots.max"));
        org.junit.jupiter.api.Assertions.assertEquals("256m", manifest.at("/spec/flinkConfiguration/jobmanager.memory.off-heap.size").asText());
        cluster.setMaxTaskManagers(3);
        cluster.setDefaultTaskSlots(4);
        var limited = mapper.readTree(builder.buildSession(cluster, K8sSessionRuntimeService.deploymentName(cluster)));
        org.junit.jupiter.api.Assertions.assertEquals("12", limited.path("spec").path("flinkConfiguration").path("slotmanager.number-of-slots.max").asText());
        org.junit.jupiter.api.Assertions.assertFalse(manifest.path("spec").has("job"));
        org.junit.jupiter.api.Assertions.assertEquals("10", manifest.at("/metadata/labels/rayflow.io~1runtime-id").asText());
        org.junit.jupiter.api.Assertions.assertEquals("20", manifest.at("/metadata/labels/rayflow.io~1tenant-id").asText());
        org.junit.jupiter.api.Assertions.assertEquals("2", manifest.path("spec").path("flinkConfiguration").path("taskmanager.numberOfTaskSlots").asText());
        org.junit.jupiter.api.Assertions.assertEquals("NodePort", manifest.path("spec").path("flinkConfiguration").path("kubernetes.rest-service.exposed.type").asText());
    }

    @Test
    void applicationMergesRuntimeDefaultsAndValidatesEffectiveMemory() throws Exception {
        var mapper = new com.fasterxml.jackson.databind.ObjectMapper();
        var builder = new K8sFlinkDeploymentManifestBuilder(mapper, new com.rayflow.server.config.properties.RayflowArtifactProperties(null));
        var cluster = new com.rayflow.server.model.entity.FlinkCluster();
        cluster.setFlinkVersion("2.2.1");
        cluster.setDefaultJobManagerMemory("6Gi");
        cluster.setFlinkConfig("{\"jobmanager.memory.heap.size\":\"4g\",\"jobmanager.memory.off-heap.size\":\"512m\",\"jobmanager.memory.jvm-metaspace.size\":\"512m\",\"jobmanager.memory.jvm-overhead.min\":\"1g\",\"jobmanager.memory.jvm-overhead.max\":\"1g\",\"restart-strategy.type\":\"fixed-delay\"}");
        var job = new com.rayflow.server.model.entity.Job();
        job.setId(1L); job.setJobName("test"); job.setApplicationImage("flink:2.2.1");
        job.setJarUri("local:///job.jar"); job.setMainClass("Example");
        job.setFlinkConfig("{\"restart-strategy.type\":\"none\"}");
        var manifest = mapper.readTree(builder.build(job, cluster, "test", "job-1", null));
        org.junit.jupiter.api.Assertions.assertEquals("none", manifest.at("/spec/flinkConfiguration/restart-strategy.type").asText());
        org.junit.jupiter.api.Assertions.assertEquals("4g", manifest.at("/spec/flinkConfiguration/jobmanager.memory.heap.size").asText());
        job.setJobManagerMemory("4Gi");
        assertThrows(com.rayflow.common.exception.BusinessException.class, () -> builder.build(job, cluster, "test", "job-1", null));
    }

    @Test
    void splitArgsRespectsQuotedValues() {
        assertArrayEquals(
                new String[] {
                        "mysql_sync_database",
                        "--including_tables",
                        "sap_outstock_receipt",
                        "--table_conf",
                        "snapshot.time-retained=6h"
                },
                K8sFlinkDeploymentManifestBuilder.splitArgs("""
                        mysql_sync_database
                        --including_tables "sap_outstock_receipt"
                        --table_conf snapshot.time-retained=6h
                        """)
        );
    }

    @Test
    void splitArgsKeepsWhitespaceInsideQuotes() {
        assertArrayEquals(
                new String[] {"--name", "hello world", "--literal", "a b"},
                K8sFlinkDeploymentManifestBuilder.splitArgs("--name 'hello world' --literal a\\ b")
        );
    }

    @Test
    void splitArgsRejectsUnclosedQuote() {
        assertThrows(RuntimeException.class,
                () -> K8sFlinkDeploymentManifestBuilder.splitArgs("--including_tables \"sap_outstock_receipt"));
    }
}
