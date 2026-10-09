package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobExecution;
import com.rayflow.server.model.enums.JobStatus;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;
import java.util.concurrent.Executor;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class LocalJobRuntimeServiceTest {

    static {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""), Job.class);
    }

    private final JobMapper jobMapper = mock(JobMapper.class);
    private final JobExecutionService executionService = mock(JobExecutionService.class);
    private final JobRuntimeHistoryPruner historyPruner = mock(JobRuntimeHistoryPruner.class);
    private final JobAlertService alertService = mock(JobAlertService.class);
    private final SchedulerStarRocksSqlService starRocksSqlService = mock(SchedulerStarRocksSqlService.class);
    private final LocalJobRuntimeService service = new LocalJobRuntimeService(
            jobMapper,
            executionService,
            historyPruner,
            alertService,
            mock(RemoteShellExecutionService.class),
            starRocksSqlService,
            new ObjectMapper());

    @BeforeEach
    void useSynchronousExecutor() {
        ReflectionTestUtils.setField(service, "shellJobExecutor", (Executor) Runnable::run);
    }

    @Test
    void runsStarRocksCommandAndPersistsTerminalStatus() {
        Job job = new Job();
        job.setId(71L);
        job.setTenantId(4L);
        job.setCreatedBy(9L);
        job.setJobType("STARROCKS_SQL");
        job.setContent("DELETE FROM staging_orders");
        job.setStarrocksConnectionId(18L);
        job.setStarrocksStatementType("COMMAND");
        JobExecution execution = new JobExecution();
        execution.setId(81L);
        execution.setStatus(JobStatus.SUBMITTING.value());

        when(executionService.createSubmitting(71L, null, null, 4L, 9L, null)).thenReturn(execution);
        when(executionService.markLocalRunningIfSubmitting(execution)).thenReturn(true);
        when(executionService.getSummaryById(81L)).thenReturn(execution);
        when(executionService.markLocalTerminalIfActive(execution, JobStatus.FINISHED.value(), "影响行数：5"))
                .thenReturn(true);
        when(starRocksSqlService.execute("job:81", 18L, 4L, "DELETE FROM staging_orders", "COMMAND", 0))
                .thenReturn(new SchedulerStarRocksSqlService.QuerySummary(0, List.of(), false, null, true, 5));
        when(jobMapper.selectById(71L)).thenReturn(job);
        when(jobMapper.update(isNull(), any())).thenReturn(1);

        service.startStarRocksSqlJob(job, job, 4L, null, 9L);

        verify(starRocksSqlService).execute("job:81", 18L, 4L, "DELETE FROM staging_orders", "COMMAND", 0);
        verify(executionService).markLocalTerminalIfActive(execution, JobStatus.FINISHED.value(), "影响行数：5");
        verify(alertService).notifyStatusChange(job, JobStatus.RUNNING.value(), JobStatus.FINISHED.value(), null);
    }
}
