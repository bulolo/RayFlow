package com.rayflow.server.service;

import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.common.exception.BusinessException;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class GatewayResourcePolicyTest {
    @Test
    void preservesValidResourcesWhenAutomaticStartupIsDisabled() {
        var cluster = new FlinkCluster();
        cluster.setGatewayAutoStart(false);
        cluster.setGatewayCpuRequest(1.0);
        cluster.setGatewayCpuLimit(2.0);
        cluster.setGatewayMemoryRequestMiB(2048);
        cluster.setGatewayMemoryLimitMiB(2048);
        cluster.setGatewayHeapMiB(1024);
        GatewayResourcePolicy.discardDisabledDraft(cluster);
        assertEquals(new GatewayResourcePolicy.Spec(1, 2, 2048, 2048, 1024), GatewayResourcePolicy.resolve(cluster));
    }
    @Test
    void defaultsMatchLegacyResourcesAndAcceptsSmallerConfiguration() {
        var cluster = new FlinkCluster();
        assertEquals(new GatewayResourcePolicy.Spec(0.25, 0.5, 1024, 1024, 512), GatewayResourcePolicy.resolve(cluster));
        cluster.setGatewayCpuRequest(0.1);
        cluster.setGatewayCpuLimit(0.25);
        cluster.setGatewayMemoryRequestMiB(512);
        cluster.setGatewayMemoryLimitMiB(768);
        cluster.setGatewayHeapMiB(256);
        assertEquals(new GatewayResourcePolicy.Spec(0.1, 0.25, 512, 768, 256), GatewayResourcePolicy.resolve(cluster));
    }
    @Test
    void rejectsInvalidResourcesAndInsufficientNonHeapHeadroom() {
        var cluster = new FlinkCluster();
        cluster.setGatewayCpuRequest(Double.NaN);
        assertThrows(BusinessException.class, () -> GatewayResourcePolicy.resolve(cluster));
        cluster.setGatewayCpuRequest(1.0);
        assertThrows(BusinessException.class, () -> GatewayResourcePolicy.resolve(cluster));
        cluster.setGatewayCpuRequest(null);
        cluster.setGatewayMemoryRequestMiB(2048);
        assertThrows(BusinessException.class, () -> GatewayResourcePolicy.resolve(cluster));
        cluster.setGatewayMemoryRequestMiB(null);
        cluster.setGatewayHeapMiB(1024);
        assertThrows(BusinessException.class, () -> GatewayResourcePolicy.resolve(cluster));
    }
}
