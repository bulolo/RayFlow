package com.rayflow.server.service;

import com.rayflow.server.model.constants.BuiltinResourceNames;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.request.flink.FlinkSqlValidateRequest;
import com.rayflow.server.model.response.flink.FlinkSqlValidateResponse.ValidationMode;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class FlinkSqlValidationServiceTest {
    @Test
    void returnsTheActualRuntimeAndValidationModeEvenWhenValidationFails() {
        var runtimes = mock(FlinkClusterService.class);
        var variables = mock(VariableService.class);
        var service = new FlinkSqlValidationService(runtimes, variables, null, null);
        var request = new FlinkSqlValidateRequest();
        request.setClusterId(10L);
        request.setSql(" ");
        when(variables.renderSqlForCurrentTenant(" ", null)).thenReturn(" ");
        var application = new FlinkCluster();
        application.setId(10L);
        application.setClusterName("application");
        application.setClusterType("kubernetes");
        application.setDeploymentMode("application");
        var builtin = new FlinkCluster();
        builtin.setId(11L);
        builtin.setClusterName("内置");
        builtin.setGatewayAddress("http://localhost:8083");
        when(runtimes.getRequired(10L)).thenReturn(application);
        when(runtimes.getRequiredGlobalByName(BuiltinResourceNames.FLINK_RUNTIME)).thenReturn(builtin);

        var fallback = service.validate(request);
        assertEquals(false, fallback.getValid());
        assertEquals(11L, fallback.getValidationRuntimeId());
        assertEquals("内置", fallback.getValidationRuntimeName());
        assertEquals(ValidationMode.BUILTIN_FALLBACK, fallback.getValidationMode());

        application.setGatewayAddress("http://localhost:8084");
        var direct = service.validate(request);
        assertEquals(10L, direct.getValidationRuntimeId());
        assertEquals(ValidationMode.REQUESTED_RUNTIME, direct.getValidationMode());
    }
}
