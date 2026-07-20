package com.rayflow.server.service;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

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
}
