package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.SchedulerExecutionMapper;
import com.rayflow.server.mapper.SchedulerNodeExecutionMapper;
import com.rayflow.server.mapper.SchedulerWorkflowVariableMapper;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobVersion;
import com.rayflow.server.model.entity.SchedulerExecution;
import com.rayflow.server.model.entity.SchedulerNodeExecution;
import com.rayflow.server.model.entity.SchedulerWorkflow;
import com.rayflow.server.model.entity.SchedulerWorkflowEdge;
import com.rayflow.server.model.entity.SchedulerWorkflowNode;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_MODE_TOPOLOGY;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_FAILED;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_PENDING;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_RUNNING;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_SKIPPED;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_SUCCESS;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doCallRealMethod;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class SchedulerWorkflowRunnerTest {

    private static SchedulerWorkflowRunner createRunner(
            JobRuntimeService jobRuntimeService,
            JobService jobService,
            JobVersionService jobVersionService,
            JobStatusSyncService jobStatusSyncService,
            JobAlertService jobAlertService,
            SchedulerExecutionMapper executionMapper,
            SchedulerNodeExecutionMapper nodeExecutionMapper,
            SchedulerWorkflowVariableMapper workflowVariableMapper,
            SchedulerExecutionLogService executionLogService,
            SchedulerWorkflowGraphPolicy graphPolicy,
            SchedulerWorkflowAlertService workflowAlertService,
            RemoteShellExecutionService shellService,
            DatabaseSqlExecutionService starRocksService,
            VariableService variableService) {
        var executionState = new SchedulerExecutionState(executionMapper);
        var nodeExecutor = new SchedulerNodeExecutor(
                jobRuntimeService, jobService, jobVersionService, jobStatusSyncService, jobAlertService,
                executionState, nodeExecutionMapper, executionLogService, shellService, starRocksService, variableService);
        return new SchedulerWorkflowRunner(
                executionState, nodeExecutor, nodeExecutionMapper, workflowVariableMapper,
                executionLogService, graphPolicy, workflowAlertService);
    }

    @Test
    void startsIndependentDagNodesConcurrently() {
        SchedulerExecutionMapper executionMapper = mock(SchedulerExecutionMapper.class);
        RemoteShellExecutionService shellService = mock(RemoteShellExecutionService.class);
        JobService jobService = mock(JobService.class);
        JobVersionService jobVersionService = mock(JobVersionService.class);
        stubLatestPublishedShell(jobService, jobVersionService, 20L, 9L, "echo ok", "/jobs");
        SchedulerWorkflowRunner runner = createRunner(
                mock(JobRuntimeService.class), jobService, jobVersionService, mock(JobStatusSyncService.class),
                mock(JobAlertService.class), executionMapper, mock(SchedulerNodeExecutionMapper.class), mock(SchedulerWorkflowVariableMapper.class),
                mock(SchedulerExecutionLogService.class), new SchedulerWorkflowGraphPolicy(), mock(SchedulerWorkflowAlertService.class), shellService,
                mock(DatabaseSqlExecutionService.class), mock(VariableService.class));
        SchedulerWorkflow workflow = new SchedulerWorkflow();
        workflow.setId(1L);
        workflow.setTenantId(2L);
        workflow.setExecutionMode(EXECUTION_MODE_TOPOLOGY);
        SchedulerExecution execution = new SchedulerExecution();
        execution.setId(10L);
        execution.setTenantId(2L);
        execution.setStatus(EXECUTION_STATUS_PENDING);
        List<SchedulerWorkflowNode> nodes = List.of(shellNode("first"), shellNode("second"));
        SchedulerNodeExecution firstExecution = shellNodeExecution("first", 30L);
        SchedulerNodeExecution secondExecution = shellNodeExecution("second", 31L);
        CountDownLatch bothStarted = new CountDownLatch(2);
        doAnswer(invocation -> {
            bothStarted.countDown();
            if (!bothStarted.await(2, TimeUnit.SECONDS)) {
                throw new AssertionError("independent nodes were not started concurrently");
            }
            return new RemoteShellExecutionService.ShellResult(0, "ok\n", "", false, false);
        }).when(shellService).executeScript(anyString(), eq(9L), eq(2L), anyString(), any(), any(), eq(0));
        when(executionMapper.update(any(), any())).thenReturn(1);
        when(executionMapper.selectById(10L)).thenReturn(execution);

        runner.execute(workflow, execution, nodes, List.of(), Map.of(
                "first", firstExecution,
                "second", secondExecution), Map.of());

        assertEquals(EXECUTION_STATUS_SUCCESS, firstExecution.getStatus());
        assertEquals(EXECUTION_STATUS_SUCCESS, secondExecution.getStatus());
    }

    @Test
    void streamingFlinkNodeCompletesOnSubmissionAndReleasesDownstream() {
        JobRuntimeService jobRuntimeService = mock(JobRuntimeService.class);
        SchedulerExecutionMapper executionMapper = mock(SchedulerExecutionMapper.class);
        SchedulerNodeExecutionMapper nodeExecutionMapper = mock(SchedulerNodeExecutionMapper.class);
        RemoteShellExecutionService shellService = mock(RemoteShellExecutionService.class);
        JobService jobService = mock(JobService.class);
        JobVersionService jobVersionService = mock(JobVersionService.class);
        stubLatestPublishedShell(jobService, jobVersionService, 20L, 9L, "echo ok", "/jobs");
        SchedulerWorkflowRunner runner = createRunner(
                jobRuntimeService, jobService, jobVersionService, mock(JobStatusSyncService.class),
                mock(JobAlertService.class), executionMapper, nodeExecutionMapper, mock(SchedulerWorkflowVariableMapper.class),
                mock(SchedulerExecutionLogService.class), new SchedulerWorkflowGraphPolicy(), mock(SchedulerWorkflowAlertService.class), shellService,
                mock(DatabaseSqlExecutionService.class), mock(VariableService.class));
        SchedulerWorkflow workflow = new SchedulerWorkflow();
        workflow.setId(1L);
        workflow.setTenantId(2L);
        workflow.setExecutionMode(EXECUTION_MODE_TOPOLOGY);
        SchedulerExecution execution = new SchedulerExecution();
        execution.setId(10L);
        execution.setTenantId(2L);
        execution.setStatus(EXECUTION_STATUS_PENDING);

        SchedulerWorkflowNode streamNode = new SchedulerWorkflowNode();
        streamNode.setNodeKey("stream");
        streamNode.setNodeType("FLINK");
        streamNode.setJobId(20L);
        SchedulerWorkflowNode downstreamNode = shellNode("after-stream");
        SchedulerWorkflowEdge edge = new SchedulerWorkflowEdge();
        edge.setFromNodeKey("stream");
        edge.setToNodeKey("after-stream");

        SchedulerNodeExecution streamExecution = new SchedulerNodeExecution();
        streamExecution.setId(30L);
        streamExecution.setExecutionId(10L);
        streamExecution.setWorkflowId(1L);
        streamExecution.setTenantId(2L);
        streamExecution.setNodeKey("stream");
        streamExecution.setNodeType("FLINK");
        SchedulerNodeExecution downstreamExecution = shellNodeExecution("after-stream", 31L);
        Job runtimeJob = new Job();
        runtimeJob.setRuntimeMode("STREAMING");
        runtimeJob.setFlinkJobId("flink-stream-id");

        when(executionMapper.update(any(), any())).thenReturn(1);
        when(executionMapper.selectById(10L)).thenReturn(execution);
        when(jobRuntimeService.startLatestPublishedJobForTenant(eq(20L), eq(2L), any(), any(), any())).thenReturn(runtimeJob);
        when(shellService.executeScript(eq("scheduler-node:31"), eq(9L), eq(2L), eq("echo ok"), any(), any(), eq(0)))
                .thenReturn(new RemoteShellExecutionService.ShellResult(0, "ok\n", "", false, false));

        runner.execute(workflow, execution, List.of(streamNode, downstreamNode), List.of(edge),
                Map.of("stream", streamExecution, "after-stream", downstreamExecution), Map.of());

        assertEquals(EXECUTION_STATUS_SUCCESS, streamExecution.getStatus());
        assertEquals(EXECUTION_STATUS_SUCCESS, downstreamExecution.getStatus());
        assertEquals("flink-stream-id", streamExecution.getFlinkRuntimeJobId());
        verify(nodeExecutionMapper, times(2)).updateById(streamExecution);
        verify(shellService).executeScript(eq("scheduler-node:31"), eq(9L), eq(2L), eq("echo ok"), any(), any(), eq(0));
        verify(jobRuntimeService).startLatestPublishedJobForTenant(eq(20L), eq(2L), any(), any(), any());
    }

    private SchedulerWorkflowNode shellNode(String nodeKey) {
        SchedulerWorkflowNode node = new SchedulerWorkflowNode();
        node.setNodeKey(nodeKey);
        node.setNodeType("SHELL");
        node.setJobId(20L);
        node.setServerConnectionId(9L);
        node.setShellScript("echo ok");
        return node;
    }

    private static void stubLatestPublishedShell(
            JobService jobService,
            JobVersionService versionService,
            Long jobId,
            Long connectionId,
            String script,
            String workingDirectory) {
        Job job = new Job();
        job.setId(jobId);
        job.setJobType("SHELL");
        JobVersion version = new JobVersion();
        version.setId(70L);
        version.setVersionName("V7");
        Job snapshot = new Job();
        snapshot.setJobType("SHELL");
        snapshot.setServerConnectionId(connectionId);
        snapshot.setContent(script);
        snapshot.setShellWorkingDirectory(workingDirectory);
        when(jobService.getRequiredForTenant(jobId, 2L)).thenReturn(job);
        when(versionService.latestVersionRequired(jobId, 2L)).thenReturn(version);
        when(versionService.readSnapshot(version, job)).thenReturn(snapshot);
    }

    private SchedulerNodeExecution shellNodeExecution(String nodeKey, long id) {
        SchedulerNodeExecution nodeExecution = new SchedulerNodeExecution();
        nodeExecution.setId(id);
        nodeExecution.setExecutionId(10L);
        nodeExecution.setWorkflowId(1L);
        nodeExecution.setTenantId(2L);
        nodeExecution.setNodeKey(nodeKey);
        nodeExecution.setNodeType("SHELL");
        return nodeExecution;
    }

    @Test
    void executesRemoteShellNodeAndStoresSuccess() {
        SchedulerExecutionMapper executionMapper = mock(SchedulerExecutionMapper.class);
        SchedulerNodeExecutionMapper nodeExecutionMapper = mock(SchedulerNodeExecutionMapper.class);
        RemoteShellExecutionService shellService = mock(RemoteShellExecutionService.class);
        SchedulerWorkflow workflow = new SchedulerWorkflow();
        workflow.setId(1L);
        workflow.setTenantId(2L);
        workflow.setExecutionMode(EXECUTION_MODE_TOPOLOGY);
        SchedulerExecution execution = new SchedulerExecution();
        execution.setId(10L);
        execution.setTenantId(2L);
        execution.setStatus(EXECUTION_STATUS_PENDING);
        SchedulerWorkflowNode node = new SchedulerWorkflowNode();
        node.setNodeKey("shell_node");
        node.setNodeType("SHELL");
        node.setJobId(20L);
        node.setServerConnectionId(9L);
        node.setShellScript("echo ok");
        SchedulerNodeExecution nodeExecution = new SchedulerNodeExecution();
        nodeExecution.setId(30L);
        nodeExecution.setNodeType("SHELL");

        JobService jobService = mock(JobService.class);
        JobVersionService jobVersionService = mock(JobVersionService.class);
        stubLatestPublishedShell(jobService, jobVersionService, 20L, 15L, "echo latest", "/published");
        when(executionMapper.update(any(), any())).thenReturn(1);
        when(executionMapper.selectById(10L)).thenReturn(execution);
        when(shellService.executeScript(eq("scheduler-node:30"), eq(15L), eq(2L), eq("echo latest"), eq("/published"), any(), eq(0)))
                .thenReturn(new RemoteShellExecutionService.ShellResult(0, "ok\n", "", false, false));

        SchedulerWorkflowRunner runner = createRunner(
                mock(JobRuntimeService.class), jobService, jobVersionService, mock(JobStatusSyncService.class),
                mock(JobAlertService.class), executionMapper, nodeExecutionMapper, mock(SchedulerWorkflowVariableMapper.class), mock(SchedulerExecutionLogService.class),
                new SchedulerWorkflowGraphPolicy(), mock(SchedulerWorkflowAlertService.class), shellService,
                mock(DatabaseSqlExecutionService.class), mock(VariableService.class));

        runner.execute(workflow, execution, List.of(node), List.of(), Map.of("shell_node", nodeExecution), Map.of());

        assertEquals(EXECUTION_STATUS_SUCCESS, nodeExecution.getStatus());
        assertEquals(15L, nodeExecution.getServerConnectionId());
        verify(shellService).executeScript(eq("scheduler-node:30"), eq(15L), eq(2L), eq("echo latest"), eq("/published"), any(), eq(0));
    }

    @Test
    void skipsDisabledNodeWithoutSubmittingFlinkJob() {
        JobRuntimeService jobRuntimeService = mock(JobRuntimeService.class);
        SchedulerExecutionMapper executionMapper = mock(SchedulerExecutionMapper.class);
        SchedulerNodeExecutionMapper nodeExecutionMapper = mock(SchedulerNodeExecutionMapper.class);
        SchedulerWorkflowVariableMapper workflowVariableMapper = mock(SchedulerWorkflowVariableMapper.class);
        SchedulerWorkflowRunner runner = createRunner(
                jobRuntimeService,
                mock(JobService.class),
                mock(JobVersionService.class),
                mock(JobStatusSyncService.class),
                mock(JobAlertService.class),
                executionMapper,
                nodeExecutionMapper,
                workflowVariableMapper,
                mock(SchedulerExecutionLogService.class),
                new SchedulerWorkflowGraphPolicy(),
                mock(SchedulerWorkflowAlertService.class),
                mock(RemoteShellExecutionService.class),
                mock(DatabaseSqlExecutionService.class),
                mock(VariableService.class));

        SchedulerWorkflow workflow = new SchedulerWorkflow();
        workflow.setId(1L);
        workflow.setTenantId(2L);
        workflow.setExecutionMode(EXECUTION_MODE_TOPOLOGY);
        SchedulerExecution execution = new SchedulerExecution();
        execution.setId(10L);
        execution.setTenantId(2L);
        execution.setStatus(EXECUTION_STATUS_PENDING);
        SchedulerWorkflowNode node = new SchedulerWorkflowNode();
        node.setNodeKey("disabled_node");
        node.setJobId(20L);
        node.setExecutionEnabled(false);
        SchedulerNodeExecution nodeExecution = new SchedulerNodeExecution();
        nodeExecution.setId(30L);
        nodeExecution.setExecutionId(10L);
        nodeExecution.setWorkflowId(1L);
        nodeExecution.setNodeKey("disabled_node");
        nodeExecution.setTenantId(2L);

        when(executionMapper.selectById(10L)).thenReturn(execution);
        when(executionMapper.update(any(), any())).thenReturn(1);
        when(workflowVariableMapper.selectList(any())).thenReturn(List.of());

        runner.execute(
                workflow,
                execution,
                List.of(node),
                List.of(),
                Map.of("disabled_node", nodeExecution));

        ArgumentCaptor<SchedulerNodeExecution> nodeCaptor = ArgumentCaptor.forClass(SchedulerNodeExecution.class);
        verify(nodeExecutionMapper).updateById(nodeCaptor.capture());
        assertEquals(EXECUTION_STATUS_SKIPPED, nodeCaptor.getValue().getStatus());
        verify(jobRuntimeService, never()).startLatestPublishedJobForTenant(any(), any(), any(), any(), any());
    }

    @Test
    void zeroNodeTimeoutMeansUnlimitedAndPositiveTimeoutUsesConfiguredMinutes() {
        LocalDateTime startedAt = LocalDateTime.of(2026, 9, 1, 5, 45);

        assertNull(SchedulerNodeExecutor.resolveNodeDeadline(startedAt, 0));
        assertEquals(startedAt.plusMinutes(120), SchedulerNodeExecutor.resolveNodeDeadline(startedAt, 120));
    }

    @Test
    void starRocksAssertionFailurePersistsTerminalNodeWithoutRetrying() {
        SchedulerExecutionMapper executionMapper = mock(SchedulerExecutionMapper.class);
        SchedulerNodeExecutionMapper nodeMapper = mock(SchedulerNodeExecutionMapper.class);
        DatabaseSqlExecutionService sqlService = mock(DatabaseSqlExecutionService.class);
        JobService jobService = mock(JobService.class);
        JobVersionService versionService = mock(JobVersionService.class);
        VariableService variables = mock(VariableService.class);
        SchedulerWorkflowRunner runner = createRunner(
                mock(JobRuntimeService.class), jobService, versionService, mock(JobStatusSyncService.class),
                mock(JobAlertService.class), executionMapper, nodeMapper, mock(SchedulerWorkflowVariableMapper.class),
                mock(SchedulerExecutionLogService.class), new SchedulerWorkflowGraphPolicy(),
                mock(SchedulerWorkflowAlertService.class), mock(RemoteShellExecutionService.class), sqlService, variables);
        SchedulerWorkflow workflow = new SchedulerWorkflow();
        SchedulerExecution execution = new SchedulerExecution();
        execution.setId(10L);
        execution.setTenantId(2L);
        execution.setStatus(EXECUTION_STATUS_PENDING);
        SchedulerWorkflowNode node = new SchedulerWorkflowNode();
        node.setNodeKey("validate");
        node.setJobId(20L);
        node.setNodeType("DB_SQL");
        node.setMaxRetries(2);
        SchedulerNodeExecution nodeExecution = new SchedulerNodeExecution();
        nodeExecution.setId(30L);
        nodeExecution.setStatus(EXECUTION_STATUS_PENDING);
        Job job = new Job();
        job.setId(20L);
        job.setStarrocksConnectionId(9L);
        job.setContent("SELECT id FROM orders");
        job.setDatabaseSqlResultAssertions("[{\"target\":\"ROW_COUNT\",\"operator\":\"EQ\",\"expectedValue\":\"0\"}]");
        JobVersion version = new JobVersion();
        version.setId(31L);
        version.setVersionName("V1");
        when(executionMapper.update(any(), any())).thenReturn(1);
        when(executionMapper.selectById(10L)).thenReturn(execution);
        when(jobService.getRequiredForTenant(20L, 2L)).thenReturn(job);
        when(versionService.latestVersionRequired(20L, 2L)).thenReturn(version);
        when(versionService.readSnapshot(version, job)).thenReturn(job);
        when(variables.renderText(job.getContent(), 2L, Map.of(), true)).thenReturn(job.getContent());
        doCallRealMethod().when(sqlService).executeJob(any(), any(), any(), any(), any(), anyInt());
        when(sqlService.executeStarRocks("scheduler-node:30", 9L, 2L, job.getContent(), "QUERY", 0))
                .thenReturn(new DatabaseSqlExecutionService.QuerySummary(1, List.of(), false, null, false, 0));

        runner.execute(workflow, execution, List.of(node), List.of(), Map.of("validate", nodeExecution), Map.of());

        assertEquals(EXECUTION_STATUS_FAILED, nodeExecution.getStatus());
        assertNotNull(nodeExecution.getFinishedAt());
        assertTrue(nodeExecution.getMessage().contains("SQL 结果不符合断言"));
        verify(sqlService).executeStarRocks("scheduler-node:30", 9L, 2L, job.getContent(), "QUERY", 0);
        verify(nodeMapper, times(2)).updateById(nodeExecution);
    }

    @Test
    void workflowFailureSummaryIncludesStarRocksAssertionDetails() {
        SchedulerWorkflowNode node = new SchedulerWorkflowNode();
        node.setNodeKey("dim_customer_check");
        node.setJobName("维表空值检查");
        SchedulerNodeExecution nodeExecution = new SchedulerNodeExecution();
        nodeExecution.setNodeKey("dim_customer_check");
        nodeExecution.setStatus(EXECUTION_STATUS_FAILED);
        nodeExecution.setMessage("SQL 结果不符合断言：返回行数 = 0（实际 3，未通过）");

        String summary = SchedulerWorkflowRunner.buildFailureSummary(
                1, 0, List.of(node), Map.of(nodeExecution.getNodeKey(), nodeExecution));

        assertTrue(summary.contains("维表空值检查"));
        assertTrue(summary.contains("实际 3"));
    }

    @Test
    void trackedExecutionHeartbeatRunsIndependentlyOfFlinkPolling() {
        SchedulerExecutionMapper executionMapper = mock(SchedulerExecutionMapper.class);
        SchedulerWorkflowRunner runner = createRunner(
                mock(JobRuntimeService.class),
                mock(JobService.class),
                mock(JobVersionService.class),
                mock(JobStatusSyncService.class),
                mock(JobAlertService.class),
                executionMapper,
                mock(SchedulerNodeExecutionMapper.class),
                mock(SchedulerWorkflowVariableMapper.class),
                mock(SchedulerExecutionLogService.class),
                new SchedulerWorkflowGraphPolicy(),
                mock(SchedulerWorkflowAlertService.class),
                mock(RemoteShellExecutionService.class),
                mock(DatabaseSqlExecutionService.class),
                mock(VariableService.class));
        runner.trackExecution(10L);

        runner.heartbeatTrackedExecutions();
        runner.untrackExecution(10L);
        runner.heartbeatTrackedExecutions();

        ArgumentCaptor<SchedulerExecution> heartbeatCaptor = ArgumentCaptor.forClass(SchedulerExecution.class);
        verify(executionMapper).update(heartbeatCaptor.capture(), any());
        assertNotNull(heartbeatCaptor.getValue().getHeartbeatAt());
        assertNull(heartbeatCaptor.getValue().getStatus());
    }

    @Test
    void externallyFailedExecutionDoesNotOverwriteRecoveredNodeState() {
        JobRuntimeService jobRuntimeService = mock(JobRuntimeService.class);
        SchedulerExecutionMapper executionMapper = mock(SchedulerExecutionMapper.class);
        SchedulerNodeExecutionMapper nodeExecutionMapper = mock(SchedulerNodeExecutionMapper.class);
        SchedulerWorkflowAlertService workflowAlertService = mock(SchedulerWorkflowAlertService.class);
        SchedulerWorkflowRunner runner = createRunner(
                jobRuntimeService,
                mock(JobService.class),
                mock(JobVersionService.class),
                mock(JobStatusSyncService.class),
                mock(JobAlertService.class),
                executionMapper,
                nodeExecutionMapper,
                mock(SchedulerWorkflowVariableMapper.class),
                mock(SchedulerExecutionLogService.class),
                new SchedulerWorkflowGraphPolicy(),
                workflowAlertService,
                mock(RemoteShellExecutionService.class),
                mock(DatabaseSqlExecutionService.class),
                mock(VariableService.class));
        SchedulerWorkflow workflow = new SchedulerWorkflow();
        workflow.setId(1L);
        workflow.setTenantId(2L);
        workflow.setExecutionMode(EXECUTION_MODE_TOPOLOGY);
        SchedulerExecution execution = new SchedulerExecution();
        execution.setId(10L);
        execution.setTenantId(2L);
        execution.setStatus(EXECUTION_STATUS_PENDING);
        SchedulerExecution failedExecution = new SchedulerExecution();
        failedExecution.setId(10L);
        failedExecution.setStatus(EXECUTION_STATUS_FAILED);
        SchedulerWorkflowNode node = new SchedulerWorkflowNode();
        node.setNodeKey("node_a");
        node.setJobId(20L);
        SchedulerNodeExecution nodeExecution = new SchedulerNodeExecution();
        nodeExecution.setId(30L);
        nodeExecution.setExecutionId(10L);
        nodeExecution.setWorkflowId(1L);
        nodeExecution.setNodeKey("node_a");
        nodeExecution.setTenantId(2L);

        when(executionMapper.update(any(), any())).thenReturn(1);
        when(executionMapper.selectById(10L))
                .thenReturn(execution, execution, execution, failedExecution, failedExecution);
        when(jobRuntimeService.startLatestPublishedJobForTenant(eq(20L), eq(2L), any(), any(), any()))
                .thenThrow(new BusinessException(ResultCode.BAD_REQUEST.getCode(), "提交连接超时"));

        runner.execute(workflow, execution, List.of(node), List.of(), Map.of("node_a", nodeExecution), Map.of());

        verify(nodeExecutionMapper, times(1)).updateById(nodeExecution);
        assertEquals(EXECUTION_STATUS_RUNNING, nodeExecution.getStatus());
        verify(workflowAlertService, never()).notifyTerminalStatus(any(), any());
    }

    @Test
    void doesNotRetryWhenJobHasNoPublishedVersion() {
        JobRuntimeService jobRuntimeService = mock(JobRuntimeService.class);
        SchedulerExecutionMapper executionMapper = mock(SchedulerExecutionMapper.class);
        SchedulerNodeExecutionMapper nodeExecutionMapper = mock(SchedulerNodeExecutionMapper.class);
        SchedulerWorkflowVariableMapper workflowVariableMapper = mock(SchedulerWorkflowVariableMapper.class);
        SchedulerExecutionLogService executionLogService = mock(SchedulerExecutionLogService.class);
        SchedulerWorkflowAlertService workflowAlertService = mock(SchedulerWorkflowAlertService.class);
        SchedulerWorkflowRunner runner = createRunner(
                jobRuntimeService,
                mock(JobService.class),
                mock(JobVersionService.class),
                mock(JobStatusSyncService.class),
                mock(JobAlertService.class),
                executionMapper,
                nodeExecutionMapper,
                workflowVariableMapper,
                executionLogService,
                new SchedulerWorkflowGraphPolicy(),
                workflowAlertService,
                mock(RemoteShellExecutionService.class),
                mock(DatabaseSqlExecutionService.class),
                mock(VariableService.class));

        SchedulerWorkflow workflow = new SchedulerWorkflow();
        workflow.setId(1L);
        workflow.setTenantId(2L);
        workflow.setExecutionMode(EXECUTION_MODE_TOPOLOGY);
        SchedulerExecution execution = new SchedulerExecution();
        execution.setId(10L);
        execution.setTenantId(2L);
        execution.setStatus(EXECUTION_STATUS_PENDING);
        SchedulerWorkflowNode node = new SchedulerWorkflowNode();
        node.setNodeKey("unpublished_node");
        node.setJobId(20L);
        node.setMaxRetries(3);
        node.setRetryInterval(60);
        SchedulerNodeExecution nodeExecution = new SchedulerNodeExecution();
        nodeExecution.setId(30L);
        nodeExecution.setExecutionId(10L);
        nodeExecution.setWorkflowId(1L);
        nodeExecution.setNodeKey("unpublished_node");
        nodeExecution.setTenantId(2L);

        when(executionMapper.selectById(10L)).thenReturn(execution);
        when(executionMapper.update(any(), any())).thenReturn(1);
        when(workflowVariableMapper.selectList(any())).thenReturn(List.of());
        when(jobRuntimeService.startLatestPublishedJobForTenant(eq(20L), eq(2L), any(), any(), any()))
                .thenThrow(new BusinessException(ResultCode.BAD_REQUEST.getCode(), "作业还没有发布版本，请先发布后再运行"));

        runner.execute(
                workflow,
                execution,
                List.of(node),
                List.of(),
                Map.of("unpublished_node", nodeExecution));

        ArgumentCaptor<SchedulerNodeExecution> nodeCaptor = ArgumentCaptor.forClass(SchedulerNodeExecution.class);
        verify(nodeExecutionMapper, times(2)).updateById(nodeCaptor.capture());
        assertEquals(EXECUTION_STATUS_FAILED, nodeCaptor.getValue().getStatus());
        verify(jobRuntimeService, times(1)).startLatestPublishedJobForTenant(eq(20L), eq(2L), any(), any(), any());
        verify(executionLogService, never()).appendNodeExecutionLog(any(), any(), anyString(), eq("NODE_RETRY_SLEEP"), anyString());
    }
}
