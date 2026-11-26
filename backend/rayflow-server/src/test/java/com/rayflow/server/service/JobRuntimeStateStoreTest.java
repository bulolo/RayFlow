package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobExecution;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class JobRuntimeStateStoreTest {

    private final JobMapper mapper = mock(JobMapper.class);
    private final JobExecutionService executions = mock(JobExecutionService.class);
    private final JobRuntimeStateStore store = new JobRuntimeStateStore(mapper, executions);
    private static final String ERROR = "submission rejected";

    @BeforeAll
    static void initializeJobMapping() {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""), Job.class);
    }

    @Test
    void doesNotReopenCanceledOrSupersededJobs() {
        Job job = job(11L, "CANCELED");
        JobExecution canceled = execution(11L);
        when(mapper.selectOne(any())).thenReturn(job);
        when(executions.failIfSubmitting(canceled, ERROR)).thenReturn(false);

        store.failSubmission(canceled, ERROR);
        assertEquals("CANCELED", job.getStatus());

        job.setCurrentExecutionId(13L);
        job.setStatus("SUBMITTING");
        JobExecution superseded = execution(12L);
        when(executions.failIfSubmitting(superseded, ERROR)).thenReturn(true);
        store.failSubmission(superseded, ERROR);

        assertEquals("SUBMITTING", job.getStatus());
        assertEquals(13L, job.getCurrentExecutionId());
        verify(mapper, never()).update(any(), any());
    }

    @Test
    void updatesTheJobWhenItsCurrentSubmissionFails() {
        Job job = job(11L, "SUBMITTING");
        JobExecution execution = execution(11L);
        when(mapper.selectOne(any())).thenReturn(job);
        when(executions.failIfSubmitting(execution, ERROR)).thenReturn(true);

        store.failSubmission(execution, ERROR);

        assertEquals("FAILED", job.getStatus());
        verify(mapper).update(isNull(), any());
    }

    @Test
    void lateResultCannotOverwriteCancellationOrANewerExecution() {
        Job job = job(11L, "CANCELED");
        JobExecution execution = execution(11L);
        when(mapper.selectOne(any())).thenReturn(job);

        assertNull(store.completeSubmission(execution, "RUNNING", "flink-11", null));
        assertEquals("CANCELED", job.getStatus());

        job.setCurrentExecutionId(12L);
        job.setStatus("SUBMITTING");
        assertNull(store.completeSubmission(execution, "FINISHED", "flink-11", null));
        assertEquals(12L, job.getCurrentExecutionId());
        verify(executions, never()).completeIfSubmitting(any(), any(), any(), any(), any());
        verify(mapper, never()).update(any(), any());
    }

    @Test
    void recordsAnAcceptedResultOnlyIfTheExecutionIsStillSubmitting() {
        Job job = job(11L, "SUBMITTING");
        JobExecution execution = execution(11L);
        when(mapper.selectOne(any())).thenReturn(job);
        when(executions.completeIfSubmitting(execution, "RUNNING", "flink-11", "job-11", null))
                .thenReturn(false, true);

        assertNull(store.completeSubmission(execution, "RUNNING", "flink-11", "job-11"));
        assertEquals("SUBMITTING", job.getStatus());
        assertSame(job, store.completeSubmission(execution, "RUNNING", "flink-11", "job-11"));
        assertEquals("RUNNING", job.getStatus());
        assertEquals("flink-11", job.getFlinkJobId());
        assertEquals("job-11", job.getK8sDeploymentName());
        verify(mapper).update(isNull(), any());
    }

    private static Job job(Long executionId, String status) {
        Job job = new Job();
        job.setId(1L);
        job.setTenantId(2L);
        job.setCurrentExecutionId(executionId);
        job.setStatus(status);
        return job;
    }

    private static JobExecution execution(Long executionId) {
        JobExecution execution = new JobExecution();
        execution.setId(executionId);
        execution.setJobId(1L);
        execution.setTenantId(2L);
        return execution;
    }
}
