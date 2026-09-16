package com.rayflow.server.model.response.flink;

import com.rayflow.server.model.entity.FlinkCluster;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

class FlinkClusterResponseTest {

    @Test
    void runtimeDefaultsRoundTripThroughRequestAndResponse() {
        var request = new com.rayflow.server.model.request.flink.FlinkClusterRequest();
        request.setFlinkConfig("{\"jobmanager.memory.off-heap.size\":\"512m\"}");
        var cluster = com.rayflow.server.converter.FlinkClusterConverter.toEntity(request);
        assertEquals(request.getFlinkConfig(), FlinkClusterResponse.from(cluster).getFlinkConfig());
    }

    @Test
    void masksConfiguredKubeConfig() {
        FlinkCluster cluster = new FlinkCluster();
        cluster.setKubeConfigRef("enc:v1:sensitive");

        assertEquals(FlinkClusterResponse.SECRET_MASK, FlinkClusterResponse.from(cluster).getKubeConfigRef());
    }

    @Test
    void keepsMissingKubeConfigEmpty() {
        assertNull(FlinkClusterResponse.from(new FlinkCluster()).getKubeConfigRef());
    }
}
