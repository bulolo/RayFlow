package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobExecution;
import com.rayflow.server.model.enums.JobStatus;
import com.rayflow.server.model.enums.DataSourceEngine;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;
import java.util.concurrent.Executor;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.doCallRealMethod;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.junit.jupiter.api.Assertions.assertThrows;

class LocalJobRuntimeServiceTest {

    static {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""), Job.class);
    }

    private final JobMapper jobMapper = mock(JobMapper.class);
    private final JobExecutionService executionService = mock(JobExecutionService.class);
    private final JobRuntimeHistoryPruner historyPruner = mock(JobRuntimeHistoryPruner.class);
    private final JobAlertService alertService = mock(JobAlertService.class);
    private final DatabaseSqlExecutionService databaseSqlExecutionService = mock(DatabaseSqlExecutionService.class);
    private final LocalJobRuntimeService service = new LocalJobRuntimeService(
            jobMapper,
            new JobRuntimeStateStore(jobMapper, executionService),
            executionService,
            historyPruner,
            alertService,
            mock(RemoteShellExecutionService.class),
            databaseSqlExecutionService,
            new ObjectMapper());

    @BeforeEach
    void useSynchronousExecutor() {
        ReflectionTestUtils.setField(service, "shellJobExecutor", (Executor) Runnable::run);
        doCallRealMethod().when(databaseSqlExecutionService).executeJob(any(), any(), any(), any(), any(), anyInt());
    }

    @Test
    void runsStarRocksCommandAndPersistsTerminalStatus() {
        Job job = new Job();
        job.setId(71L);
        job.setTenantId(4L);
        job.setCreatedBy(9L);
        job.setJobType("DB_SQL");
        job.setContent("DELETE FROM staging_orders");
        job.setStarrocksConnectionId(18L);
        job.setDatabaseSqlStatementType("COMMAND");
        JobExecution execution = new JobExecution();
        execution.setId(81L);
        execution.setStatus(JobStatus.SUBMITTING.value());

        when(executionService.createSubmitting(71L, null, null, 4L, 9L, null)).thenReturn(execution);
        when(executionService.markLocalRunningIfSubmitting(execution)).thenReturn(true);
        when(executionService.getSummaryById(81L)).thenReturn(execution);
        when(executionService.markLocalTerminalIfActive(execution, JobStatus.FINISHED.value(), "影响行数：5"))
                .thenReturn(true);
        when(databaseSqlExecutionService.executeStarRocks("job:81", 18L, 4L, "DELETE FROM staging_orders", "COMMAND", 0))
                .thenReturn(new DatabaseSqlExecutionService.QuerySummary(0, List.of(), false, null, true, 5));
        when(jobMapper.selectById(71L)).thenReturn(job);
        when(jobMapper.update(isNull(), any())).thenReturn(1);

        service.startDatabaseSqlJob(job, job, 4L, null, 9L);

        verify(databaseSqlExecutionService).executeStarRocks("job:81", 18L, 4L, "DELETE FROM staging_orders", "COMMAND", 0);
        verify(executionService).markLocalTerminalIfActive(execution, JobStatus.FINISHED.value(), "影响行数：5");
        verify(alertService).notifyStatusChange(
                eq(job), eq(JobStatus.RUNNING.value()), eq(JobStatus.FINISHED.value()), isNull(), eq("影响行数：5"));
    }

    @Test
    void includesAssertionFailureDetailsInStarRocksFailureAlert() {
        Job job = new Job();
        job.setId(71L);
        job.setTenantId(4L);
        job.setCreatedBy(9L);
        job.setJobType("DB_SQL");
        job.setContent("SELECT id FROM dim_customer WHERE id IS NULL");
        job.setStarrocksConnectionId(18L);
        job.setDatabaseSqlStatementType("QUERY");
        job.setDatabaseSqlResultAssertions("[{\"target\":\"ROW_COUNT\",\"operator\":\"EQ\",\"expectedValue\":\"0\"}]");
        JobExecution execution = new JobExecution();
        execution.setId(82L);
        execution.setStatus(JobStatus.SUBMITTING.value());

        when(executionService.createSubmitting(71L, null, null, 4L, 9L, null)).thenReturn(execution);
        when(executionService.markLocalRunningIfSubmitting(execution)).thenReturn(true);
        when(executionService.markLocalTerminalIfActive(
                eq(execution), eq(JobStatus.FAILED.value()), contains("实际 1"))).thenReturn(true);
        when(executionService.isCanceled(82L)).thenReturn(false);
        when(databaseSqlExecutionService.executeStarRocks("job:82", 18L, 4L, job.getContent(), "QUERY", 0))
                .thenReturn(new DatabaseSqlExecutionService.QuerySummary(
                        1, List.of("{id=null}"), false, null, false, 0));
        when(jobMapper.selectById(71L)).thenReturn(job);
        when(jobMapper.update(isNull(), any())).thenReturn(1);

        service.startDatabaseSqlJob(job, job, 4L, null, 9L);

        verify(alertService).notifyStatusChange(
                eq(job),
                eq(JobStatus.RUNNING.value()),
                eq(JobStatus.FAILED.value()),
                isNull(),
                contains("DB SQL 结果断言失败"));
        verify(alertService).notifyStatusChange(
                eq(job),
                eq(JobStatus.RUNNING.value()),
                eq(JobStatus.FAILED.value()),
                isNull(),
                contains("实际 1"));
    }

    @Test
    void usesNativeDatabaseConnectionAndEvaluatesAssertions() {
        Job job = new Job();
        job.setId(71L);
        job.setJobType("DB_SQL");
        job.setContent("SELECT 1 AS total");
        job.setDataSourceConnectionId(18L);
        job.setDatabaseSqlStatementType("QUERY");
        job.setDatabaseSqlResultAssertions("[{\"target\":\"ROW_COUNT\",\"operator\":\"EQ\",\"expectedValue\":\"1\"}]");
        JobExecution execution = new JobExecution();
        execution.setId(83L);
        execution.setStatus(JobStatus.SUBMITTING.value());
        when(executionService.createSubmitting(71L, null, null, 4L, 9L, null)).thenReturn(execution);
        when(executionService.markLocalRunningIfSubmitting(execution)).thenReturn(true);
        when(databaseSqlExecutionService.executeDataSource("job:83", 18L, 4L, job.getContent(), "QUERY", 0))
                .thenReturn(new DatabaseSqlExecutionService.QuerySummary(1, List.of("total=1"), false, null, false, 0));

        service.startDatabaseSqlJob(job, job, 4L, null, 9L);

        verify(databaseSqlExecutionService).executeDataSource("job:83", 18L, 4L, job.getContent(), "QUERY", 0);
        verify(executionService).attachSubmitPayload(eq(execution), contains("\"dataSourceConnectionId\":18"));
        verify(executionService).markLocalTerminalIfActive(eq(execution), eq(JobStatus.FINISHED.value()), contains("断言通过"));
    }

    @Test
    void nativeSqlJobsRejectWritesAndMultipleStatements() {
        assertThrows(com.rayflow.common.exception.BusinessException.class,
                () -> DatabaseReadOnlySqlValidator.validate("DELETE FROM orders", "COMMAND", DataSourceEngine.MYSQL));
        assertThrows(com.rayflow.common.exception.BusinessException.class,
                () -> DatabaseReadOnlySqlValidator.validate("SELECT * INTO archive FROM orders", "QUERY", DataSourceEngine.SQLSERVER));
        assertThrows(com.rayflow.common.exception.BusinessException.class,
                () -> DatabaseReadOnlySqlValidator.validate("SELECT 1; SELECT 2", "QUERY", DataSourceEngine.POSTGRESQL));
        assertThrows(com.rayflow.common.exception.BusinessException.class,
                () -> DatabaseReadOnlySqlValidator.validate("SELECT '--' DELETE FROM orders", "QUERY", DataSourceEngine.SQLSERVER));
        DatabaseReadOnlySqlValidator.validate("-- summary\n SELECT 'DELETE; --' AS [message], [update] FROM orders;",
                "QUERY", DataSourceEngine.SQLSERVER);
        DatabaseReadOnlySqlValidator.validate("SELECT '" + "x".repeat(18_000) + "''value' AS message",
                "QUERY", DataSourceEngine.POSTGRESQL);
    }
}
