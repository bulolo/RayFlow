package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.model.entity.FlinkCluster;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class KubernetesResourceSpecPolicyTest {
    @Test
    void normalizesCommonHistoricalMemoryUnitsToKubernetesBinaryUnits() {
        assertEquals("2048Mi", KubernetesResourceSpecPolicy.normalizeMemoryQuantity("2048mb", "内存"));
        assertEquals("2048Mi", KubernetesResourceSpecPolicy.normalizeMemoryQuantity("2048 m", "内存"));
        assertEquals("2048Mi", KubernetesResourceSpecPolicy.normalizeMemoryQuantity("2048", "内存"));
        assertEquals("2Gi", KubernetesResourceSpecPolicy.normalizeMemoryQuantity("2gb", "内存"));
        assertEquals("1536Mi", KubernetesResourceSpecPolicy.normalizeMemoryQuantity("1.5g", "内存"));
    }

    @Test
    void rejectsInvalidHistoricalMemoryUnits() {
        assertNull(KubernetesResourceSpecPolicy.normalizeMemoryQuantity("many", "内存"));
        assertNull(KubernetesResourceSpecPolicy.normalizeMemoryQuantity("0mb", "内存"));
        assertNull(KubernetesResourceSpecPolicy.normalizeMemoryQuantity("1.5mb", "内存"));
    }

    @Test
    void canonicalizesExplicitFractionalUnitsWithoutRounding() {
        assertEquals("1536Mi", KubernetesResourceSpecPolicy.memoryQuantityOrDefault("1.5Gi", "1024Mi", "JM"));
        assertEquals("512Ki", KubernetesResourceSpecPolicy.memoryQuantityOrDefault("0.5Mi", "1024Mi", "TM"));
        assertEquals("2Gi", KubernetesResourceSpecPolicy.memoryQuantityOrDefault("2Gi", "1024Mi", "JM"));
        for (String invalid : new String[]{"2G", "0Mi", "0.00001Mi", "-1Gi"}) {
            assertThrows(BusinessException.class, () -> KubernetesResourceSpecPolicy.validateMemoryQuantity(invalid, "JM"));
        }
    }

    @Test
    void requiresMillicorePrecision() {
        for (Double valid : new Double[]{null, 0.001, 0.25, 1.001, 1024.0}) {
            assertDoesNotThrow(() -> KubernetesResourceSpecPolicy.validateCpu(valid, "CPU"));
        }
        for (Double invalid : new Double[]{Double.NaN, Double.POSITIVE_INFINITY, 0.0, 0.0001, 0.1234, 1024.001}) {
            assertThrows(BusinessException.class, () -> KubernetesResourceSpecPolicy.validateCpu(invalid, "CPU"));
        }
    }

    @Test
    void ignoresDisabledDraftButExplicitResourceSaveStillValidates() {
        var cluster = new FlinkCluster();
        cluster.setGatewayAutoStart(false);
        cluster.setGatewayCpuRequest(0.1234);
        assertThrows(BusinessException.class, () -> GatewayResourcePolicy.resolve(cluster));
        GatewayResourcePolicy.discardDisabledDraft(cluster);
        assertNull(cluster.getGatewayCpuRequest());
        assertEquals(0.25, GatewayResourcePolicy.resolve(cluster).cpuRequest());
    }
}
