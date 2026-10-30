package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.mapper.FlinkSavepointMapper;
import com.rayflow.server.model.entity.FlinkSavepoint;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobExecution;
import com.rayflow.server.model.response.flink.FlinkSavepointRecordResponse;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
import com.rayflow.server.service.submit.K8sOperatorSavepointService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class FlinkSavepointServiceTest {

    private JobService jobService;
    private FlinkClusterService flinkClusterService;
    private FlinkSavepointMapper savepointMapper;
    private JobExecutionService jobExecutionService;
    private SystemDefaultsService systemDefaultsService;
    private FlinkSavepointService service;

    @BeforeEach
    void setUp() {
        jobService = mock(JobService.class);
        flinkClusterService = mock(FlinkClusterService.class);
        savepointMapper = mock(FlinkSavepointMapper.class);
        jobExecutionService = mock(JobExecutionService.class);
        systemDefaultsService = mock(SystemDefaultsService.class);
        service = new FlinkSavepointService(jobService, flinkClusterService, savepointMapper,
                jobExecutionService, systemDefaultsService, mock(K8sOperatorApplicationSubmitter.class),
                mock(K8sOperatorSavepointService.class),
                new RayflowFlinkProperties(1, null, 1000, 1000, 1000, null, null, null, null, null),
                mock(JdbcTemplate.class),
                new ObjectMapper());
    }

    @Test
    void recognizesOperatorTerminalStatuses() {
        assertTrue(FlinkSavepointService.isSuccessfulSavepointStatus("SUCCEEDED"));
        assertTrue(FlinkSavepointService.isFailedSavepointStatus("ERROR"));
        assertTrue(FlinkSavepointService.isFailedSavepointStatus("CANCELLED"));
        assertFalse(FlinkSavepointService.isFailedSavepointStatus("TRIGGERING"));
    }

    @Test
    void listsEmptyHistoryWithoutResolvingRuntime() {
        Job job = job(12L);
        when(jobService.getRequired(12L)).thenReturn(job);
        when(savepointMapper.selectCount(any())).thenReturn(0L);
        when(systemDefaultsService.savepointRetention(2L)).thenReturn(20);
        when(savepointMapper.selectList(any())).thenReturn(List.of());

        assertTrue(service.listByJob(12L).isEmpty());

        verify(jobExecutionService, never()).getCurrentRuntimeReference(any());
        verify(flinkClusterService, never()).getRequiredForTenant(any(), any());
    }

    @Test
    void returnsStoredHistoryWhenPendingSyncReferencesDeletedRuntime() {
        Job job = job(18L);
        job.setCurrentExecutionId(5245L);
        JobExecution execution = new JobExecution();
        execution.setId(5245L);
        execution.setJobId(18L);
        execution.setTenantId(2L);
        execution.setRuntimeClusterId(9L);
        FlinkSavepoint savepoint = new FlinkSavepoint();
        savepoint.setId(101L);
        savepoint.setJobId(18L);
        savepoint.setTenantId(2L);
        savepoint.setStatus("COMPLETED");
        savepoint.setLocation("s3://savepoints/previous");
        when(jobService.getRequired(18L)).thenReturn(job);
        when(savepointMapper.selectCount(any())).thenReturn(1L);
        when(jobExecutionService.getCurrentRuntimeReference(job)).thenReturn(execution);
        when(jobExecutionService.resolveRuntimeClusterId(execution, 3L)).thenReturn(9L);
        when(flinkClusterService.getRequiredForTenant(9L, 2L))
                .thenThrow(new BusinessException(ResultCode.NOT_FOUND));
        when(systemDefaultsService.savepointRetention(2L)).thenReturn(20);
        when(savepointMapper.selectList(any())).thenReturn(List.of(savepoint));

        List<FlinkSavepointRecordResponse> records = service.listByJob(18L);

        assertEquals(1, records.size());
        assertEquals("s3://savepoints/previous", records.get(0).getLocation());
        verify(flinkClusterService, never()).getRequiredForTenant(3L, 2L);
    }

    private Job job(Long id) {
        Job job = new Job();
        job.setId(id);
        job.setTenantId(2L);
        job.setClusterId(3L);
        return job;
    }
}
