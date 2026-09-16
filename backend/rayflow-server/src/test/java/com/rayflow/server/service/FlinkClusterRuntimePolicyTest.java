package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.model.entity.FlinkCluster;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

class FlinkClusterRuntimePolicyTest {
    @Test
    void validatesMemoryBudgetForBothKubernetesModesAndAllowsClearing() {
        for (String mode : new String[]{"session", "application"}) {
            var cluster = new FlinkCluster();
            cluster.setClusterType("kubernetes"); cluster.setDeploymentMode(mode); cluster.setImage("flink:2.2.1");
            cluster.setFlinkConfig("{\"jobmanager.memory.heap.size\":\"4g\"}");
            FlinkClusterRuntimePolicy.normalizeRuntimeFields(cluster);
            assertThrows(BusinessException.class, () -> FlinkClusterRuntimePolicy.validateRuntimeFields(cluster));
            cluster.setFlinkConfig("");
            FlinkClusterRuntimePolicy.normalizeRuntimeFields(cluster);
            org.junit.jupiter.api.Assertions.assertEquals("{}", cluster.getFlinkConfig());
            assertDoesNotThrow(() -> FlinkClusterRuntimePolicy.validateRuntimeFields(cluster));
        }
    }

    @Test
    void rejectsUnsupportedSessionVersionBeforeCreatingResources() {
        FlinkCluster cluster = new FlinkCluster();
        cluster.setClusterType("kubernetes");
        cluster.setDeploymentMode("session");
        cluster.setImage("flink:1.20.1");
        FlinkClusterRuntimePolicy.normalizeRuntimeFields(cluster);
        assertThrows(BusinessException.class, () -> FlinkClusterRuntimePolicy.validateRuntimeFields(cluster));
    }
    @Test
    void kubernetesSessionIsPreservedAndNeedsNoGateway() {
        FlinkCluster cluster = new FlinkCluster();
        cluster.setClusterType("kubernetes");
        cluster.setDeploymentMode("session");
        cluster.setImage("flink:2.2.1");
        FlinkClusterRuntimePolicy.normalizeRuntimeFields(cluster);
        org.junit.jupiter.api.Assertions.assertEquals("session", cluster.getDeploymentMode());
        assertNull(cluster.getGatewayAddress());
        assertDoesNotThrow(() -> FlinkClusterRuntimePolicy.validateRuntimeFields(cluster));
    }

    @Test
    void standaloneRequiresSqlGatewayAddress() {
        FlinkCluster cluster = standaloneRuntime();
        cluster.setGatewayAddress(null);

        assertThrows(BusinessException.class, () -> FlinkClusterRuntimePolicy.validateRuntimeFields(cluster));
    }

    @Test
    void standaloneWithRestAndSqlGatewayPassesValidation() {
        FlinkCluster cluster = standaloneRuntime();

        assertDoesNotThrow(() -> FlinkClusterRuntimePolicy.validateRuntimeFields(cluster));
    }

    @Test
    void kubernetesRuntimeDoesNotRequireSqlGatewayAddress() {
        FlinkCluster cluster = new FlinkCluster();
        cluster.setClusterType("kubernetes");
        cluster.setImage("flink:2.2.1");

        FlinkClusterRuntimePolicy.normalizeRuntimeFields(cluster);

        assertNull(cluster.getGatewayAddress());
        assertDoesNotThrow(() -> FlinkClusterRuntimePolicy.validateRuntimeFields(cluster));
    }

    @Test
    void standaloneKeepsRuntimeManagedDependencyMode() {
        FlinkCluster cluster = standaloneRuntime();
        cluster.setJarBaseline("RUNTIME_MANAGED");

        FlinkClusterRuntimePolicy.normalizeRuntimeFields(cluster);

        org.junit.jupiter.api.Assertions.assertEquals("RUNTIME_MANAGED", cluster.getJarBaseline());
    }

    private static FlinkCluster standaloneRuntime() {
        FlinkCluster cluster = new FlinkCluster();
        cluster.setClusterType("standalone");
        cluster.setAddress("http://flink-jobmanager:8081");
        cluster.setGatewayAddress("http://flink-sql-gateway:8083");
        return cluster;
    }
}
