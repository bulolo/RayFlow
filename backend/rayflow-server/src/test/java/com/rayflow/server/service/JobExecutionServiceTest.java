package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.mapper.JobExecutionMapper;
import com.rayflow.server.model.entity.JobExecution;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.LocalDateTime;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentCaptor.forClass;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class JobExecutionServiceTest {

    @Test
    void attachingSubmissionPayloadDoesNotWriteTheExecutionStatus() {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), "execution-test"),
                JobExecution.class);
        JobExecutionMapper mapper = mock(JobExecutionMapper.class);
        JobExecutionService service = new JobExecutionService(
                flinkProperties(), new com.fasterxml.jackson.databind.ObjectMapper());
        ReflectionTestUtils.setField(service, "baseMapper", mapper);
        JobExecution execution = execution(8L, "SUBMITTING");

        service.attachSubmitPayload(execution, "{\"jobType\":\"SQL\"}");

        var update = forClass(LambdaUpdateWrapper.class);
        verify(mapper).update(isNull(), update.capture());
        assertTrue(update.getValue().getSqlSet().contains("submit_payload="));
        assertFalse(update.getValue().getSqlSet().contains("status="));
        assertEquals("{\"jobType\":\"SQL\"}", execution.getSubmitPayload());
    }

    @Test
    void schedulesDurableCleanupAfterFinishedK8sExecution() {
        JobExecution execution = execution(8L, "RUNNING");
        JobExecutionService service = service(execution);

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
        JobExecution execution = execution(9L, "RUNNING");
        JobExecutionService service = service(execution);

        service.syncK8sStatus(9L, "SUSPENDED", null, 3L, "{\"jobState\":\"SUSPENDED\"}");

        assertEquals("SUSPENDED", execution.getStatus());
        assertEquals("NOT_REQUIRED", execution.getCleanupStatus());
        assertNull(execution.getCleanupAfter());
        assertNull(execution.getEndTime());
    }

    @Test
    void updatesSameStatusWhenRuntimeProvidesNewDiagnosticFields() {
        JobExecution execution = execution(10L, "RUNNING");
        JobExecutionMapper mapper = mock(JobExecutionMapper.class);
        when(mapper.selectSyncStateById(10L)).thenReturn(execution);
        when(mapper.updateById(any(JobExecution.class))).thenReturn(1);
        JobExecutionService service = new JobExecutionService(flinkProperties(), new com.fasterxml.jackson.databind.ObjectMapper());
        ReflectionTestUtils.setField(service, "baseMapper", mapper);

        service.syncK8sStatus(10L, "RUNNING", "latest error", 3L, "{\"jobState\":\"RUNNING\"}");

        ArgumentCaptor<JobExecution> captor = forClass(JobExecution.class);
        org.mockito.Mockito.verify(mapper).updateById(captor.capture());
        JobExecution updated = captor.getValue();
        assertEquals("RUNNING", updated.getStatus());
        assertEquals("latest error", updated.getErrorLog());
        assertEquals("{\"jobState\":\"RUNNING\"}", updated.getOperatorStatusSnapshot());
        assertEquals(3L, updated.getRuntimeClusterId());
        assertNull(updated.getEndTime());
    }

    @Test
    void resolvesRuntimeClusterFromExecutionInsteadOfCurrentDraft() {
        JobExecutionService service = new JobExecutionService(
                flinkProperties(), new com.fasterxml.jackson.databind.ObjectMapper());
        JobExecution persistedRuntime = new JobExecution();
        persistedRuntime.setRuntimeClusterId(7L);

        assertEquals(7L, service.resolveRuntimeClusterId(persistedRuntime, 9L));

        JobExecution legacyRuntime = new JobExecution();
        legacyRuntime.setId(12L);
        legacyRuntime.setSubmitPayload("{\"clusterId\":8}");
        assertEquals(8L, service.resolveRuntimeClusterId(legacyRuntime, 9L));
    }

    @Test
    void identifiesCancellationFromPersistedExecutionState() {
        JobExecutionService service = spy(new JobExecutionService(
                flinkProperties(), new com.fasterxml.jackson.databind.ObjectMapper()));
        JobExecution canceled = execution(14L, "CANCELED");
        JobExecution running = execution(15L, "RUNNING");
        doReturn(canceled).when(service).getSummaryById(14L);
        doReturn(running).when(service).getSummaryById(15L);

        assertTrue(service.isCanceled(14L));
        assertFalse(service.isCanceled(15L));
        assertFalse(service.isCanceled(null));
    }

    private static JobExecutionService service(JobExecution execution) {
        JobExecutionMapper mapper = mock(JobExecutionMapper.class);
        when(mapper.selectSyncStateById(execution.getId())).thenReturn(execution);
        when(mapper.updateById(any(JobExecution.class))).thenReturn(1);
        JobExecutionService service = new JobExecutionService(flinkProperties(), new com.fasterxml.jackson.databind.ObjectMapper());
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

    private static JobExecution execution(Long id, String status) {
        JobExecution execution = new JobExecution();
        execution.setId(id);
        execution.setStatus(status);
        execution.setCleanupStatus("NOT_REQUIRED");
        execution.setCleanupAttempts(0);
        execution.setStartTime(LocalDateTime.of(2026, 8, 10, 0, 0, 0));
        return execution;
    }
}
