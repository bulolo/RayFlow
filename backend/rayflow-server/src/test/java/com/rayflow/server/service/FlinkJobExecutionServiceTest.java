package com.rayflow.server.service;

import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.mapper.FlinkJobExecutionMapper;
import com.rayflow.server.model.entity.FlinkJobExecution;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.LocalDateTime;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentCaptor.forClass;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class FlinkJobExecutionServiceTest {

    @Test
    void schedulesDurableCleanupAfterFinishedK8sExecution() {
        FlinkJobExecution execution = execution(8L, "RUNNING");
        FlinkJobExecutionService service = service(execution);

        service.syncK8sStatus(8L, "FINISHED", null, 3L, "{\"jobState\":\"FINISHED\"}");

        assertEquals("FINISHED", execution.getStatus());
        assertEquals(3L, execution.getRuntimeClusterId());
        assertEquals("PENDING", execution.getCleanupStatus());
        assertEquals(0, execution.getCleanupAttempts());
        assertNotNull(execution.getCleanupAfter());
        assertNotNull(execution.getEndTime());
        assertNotNull(execution.getDuration());
        assertEquals("{\"jobState\":\"FINISHED\"}", execution.getOperatorStatusSnapshot());
    }

    @Test
    void doesNotScheduleCleanupForSuspendedExecution() {
        FlinkJobExecution execution = execution(9L, "RUNNING");
        FlinkJobExecutionService service = service(execution);

        service.syncK8sStatus(9L, "SUSPENDED", null, 3L, "{\"jobState\":\"SUSPENDED\"}");

        assertEquals("SUSPENDED", execution.getStatus());
        assertEquals("NOT_REQUIRED", execution.getCleanupStatus());
        assertNull(execution.getCleanupAfter());
        assertNull(execution.getEndTime());
    }

    @Test
    void updatesSameStatusWhenRuntimeProvidesNewDiagnosticFields() {
        FlinkJobExecution execution = execution(10L, "RUNNING");
        FlinkJobExecutionMapper mapper = mock(FlinkJobExecutionMapper.class);
        when(mapper.selectSyncStateById(10L)).thenReturn(execution);
        when(mapper.updateById(any(FlinkJobExecution.class))).thenReturn(1);
        FlinkJobExecutionService service = new FlinkJobExecutionService(flinkProperties(), new com.fasterxml.jackson.databind.ObjectMapper());
        ReflectionTestUtils.setField(service, "baseMapper", mapper);

        service.syncK8sStatus(10L, "RUNNING", "latest error", 3L, "{\"jobState\":\"RUNNING\"}");

        ArgumentCaptor<FlinkJobExecution> captor = forClass(FlinkJobExecution.class);
        org.mockito.Mockito.verify(mapper).updateById(captor.capture());
        FlinkJobExecution updated = captor.getValue();
        assertEquals("RUNNING", updated.getStatus());
        assertEquals("latest error", updated.getErrorLog());
        assertEquals("{\"jobState\":\"RUNNING\"}", updated.getOperatorStatusSnapshot());
        assertEquals(3L, updated.getRuntimeClusterId());
        assertNull(updated.getEndTime());
    }

    @Test
    void resolvesRuntimeClusterFromExecutionInsteadOfCurrentDraft() {
        FlinkJobExecutionService service = new FlinkJobExecutionService(
                flinkProperties(), new com.fasterxml.jackson.databind.ObjectMapper());
        FlinkJobExecution persistedRuntime = new FlinkJobExecution();
        persistedRuntime.setRuntimeClusterId(7L);

        assertEquals(7L, service.resolveRuntimeClusterId(persistedRuntime, 9L));

        FlinkJobExecution legacyRuntime = new FlinkJobExecution();
        legacyRuntime.setId(12L);
        legacyRuntime.setSubmitPayload("{\"clusterId\":8}");
        assertEquals(8L, service.resolveRuntimeClusterId(legacyRuntime, 9L));
    }

    private static FlinkJobExecutionService service(FlinkJobExecution execution) {
        FlinkJobExecutionMapper mapper = mock(FlinkJobExecutionMapper.class);
        when(mapper.selectSyncStateById(execution.getId())).thenReturn(execution);
        when(mapper.updateById(any(FlinkJobExecution.class))).thenReturn(1);
        FlinkJobExecutionService service = new FlinkJobExecutionService(flinkProperties(), new com.fasterxml.jackson.databind.ObjectMapper());
        ReflectionTestUtils.setField(service, "baseMapper", mapper);
        return service;
    }

    private static RayflowFlinkProperties flinkProperties() {
        return new RayflowFlinkProperties(
                1,
                "/tmp/savepoints",
                3000,
                120000,
                300000,
                "",
                new RayflowFlinkProperties.SqlGateway(30000L, 60000L, 600000L),
                new RayflowFlinkProperties.Watcher(5),
                new RayflowFlinkProperties.K8sCleanup(300L, 300L, 60L, 15000L, 10000L),
                new RayflowFlinkProperties.BuiltinRuntime("", "", "2.2.1", "flink:2.2.1"));
    }

    private static FlinkJobExecution execution(Long id, String status) {
        FlinkJobExecution execution = new FlinkJobExecution();
        execution.setId(id);
        execution.setStatus(status);
        execution.setCleanupStatus("NOT_REQUIRED");
        execution.setCleanupAttempts(0);
        execution.setStartTime(LocalDateTime.of(2026, 8, 10, 0, 0, 0));
        return execution;
    }
}
