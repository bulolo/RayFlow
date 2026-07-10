package com.rayflow.server.service;

import com.rayflow.server.mapper.FlinkJobExecutionMapper;
import com.rayflow.server.model.entity.FlinkJobExecution;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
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

    private static FlinkJobExecutionService service(FlinkJobExecution execution) {
        FlinkJobExecutionMapper mapper = mock(FlinkJobExecutionMapper.class);
        when(mapper.selectById(execution.getId())).thenReturn(execution);
        when(mapper.updateById(any(FlinkJobExecution.class))).thenReturn(1);
        FlinkJobExecutionService service = new FlinkJobExecutionService();
        ReflectionTestUtils.setField(service, "baseMapper", mapper);
        ReflectionTestUtils.setField(service, "finishedRetentionSeconds", 300L);
        ReflectionTestUtils.setField(service, "failedRetentionSeconds", 1800L);
        ReflectionTestUtils.setField(service, "canceledRetentionSeconds", 60L);
        return service;
    }

    private static FlinkJobExecution execution(Long id, String status) {
        FlinkJobExecution execution = new FlinkJobExecution();
        execution.setId(id);
        execution.setStatus(status);
        execution.setCleanupStatus("NOT_REQUIRED");
        execution.setCleanupAttempts(0);
        return execution;
    }
}
