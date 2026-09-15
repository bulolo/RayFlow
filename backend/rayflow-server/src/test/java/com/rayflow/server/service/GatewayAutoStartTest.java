package com.rayflow.server.service;

import com.rayflow.server.converter.FlinkClusterConverter;
import com.rayflow.server.model.request.flink.FlinkClusterRequest;
import com.rayflow.server.model.response.flink.FlinkClusterResponse;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class GatewayAutoStartTest {
    @Test
    void distinguishesOmittedLimitFromExplicitClear() throws Exception {
        var mapper = new com.fasterxml.jackson.databind.ObjectMapper();
        var omitted = FlinkClusterConverter.toEntity(mapper.readValue("{}", FlinkClusterRequest.class));
        assertFalse(omitted.isMaxTaskManagersSpecified());
        var cleared = FlinkClusterConverter.toEntity(mapper.readValue("{\"maxTaskManagers\":null}", FlinkClusterRequest.class));
        assertTrue(cleared.isMaxTaskManagersSpecified());
        assertNull(cleared.getMaxTaskManagers());
        var limited = FlinkClusterConverter.toEntity(mapper.readValue("{\"maxTaskManagers\":3}", FlinkClusterRequest.class));
        assertEquals(3, FlinkClusterResponse.from(limited).getMaxTaskManagers());
    }
    @Test
    void converterAndResponsePreserveFalseAndLegacyResponseDefaultsTrue() {
        var request = new FlinkClusterRequest();
        assertTrue(FlinkClusterResponse.from(FlinkClusterConverter.toEntity(request)).getGatewayAutoStart());
        request.setGatewayAutoStart(false);
        var entity = FlinkClusterConverter.toEntity(request);
        assertFalse(entity.getGatewayAutoStart());
        assertFalse(FlinkClusterResponse.from(entity).getGatewayAutoStart());
    }
}
