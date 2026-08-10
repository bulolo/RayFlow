package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.SchedulerExecutionMapper;
import com.rayflow.server.mapper.SchedulerNodeExecutionMapper;
import com.rayflow.server.mapper.SchedulerWorkflowVariableMapper;
import com.rayflow.server.model.entity.SchedulerExecution;
import com.rayflow.server.model.entity.SchedulerNodeExecution;
import com.rayflow.server.model.entity.SchedulerWorkflow;
import com.rayflow.server.model.entity.SchedulerWorkflowNode;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.List;
import java.util.Map;

import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_MODE_TOPOLOGY;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_FAILED;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_RUNNING;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_SKIPPED;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class SchedulerWorkflowRunnerTest {

    @Test
    void skipsDisabledNodeWithoutSubmittingFlinkJob() {
        FlinkJobRuntimeService flinkJobRuntimeService = mock(FlinkJobRuntimeService.class);
        SchedulerExecutionMapper executionMapper = mock(SchedulerExecutionMapper.class);
        SchedulerNodeExecutionMapper nodeExecutionMapper = mock(SchedulerNodeExecutionMapper.class);
        SchedulerWorkflowVariableMapper workflowVariableMapper = mock(SchedulerWorkflowVariableMapper.class);
        SchedulerWorkflowRunner runner = new SchedulerWorkflowRunner(
                flinkJobRuntimeService,
                mock(FlinkJobStatusSyncService.class),
                executionMapper,
                nodeExecutionMapper,
                workflowVariableMapper,
                mock(SchedulerExecutionLogService.class),
                new SchedulerWorkflowGraphPolicy(),
                mock(SchedulerWorkflowAlertService.class));

        SchedulerWorkflow workflow = new SchedulerWorkflow();
        workflow.setId(1L);
        workflow.setTenantId(2L);
        workflow.setExecutionMode(EXECUTION_MODE_TOPOLOGY);
        SchedulerExecution execution = new SchedulerExecution();
        execution.setId(10L);
        execution.setTenantId(2L);
        execution.setStatus(EXECUTION_STATUS_RUNNING);
        SchedulerWorkflowNode node = new SchedulerWorkflowNode();
        node.setNodeKey("disabled_node");
        node.setFlinkJobId(20L);
        node.setExecutionEnabled(false);
        SchedulerNodeExecution nodeExecution = new SchedulerNodeExecution();
        nodeExecution.setId(30L);
        nodeExecution.setExecutionId(10L);
        nodeExecution.setWorkflowId(1L);
        nodeExecution.setNodeKey("disabled_node");
        nodeExecution.setTenantId(2L);

        when(executionMapper.selectById(10L)).thenReturn(execution);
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
        verify(flinkJobRuntimeService, never()).startLatestPublishedJobForTenant(any(), any(), any(), any());
    }

    @Test
    void doesNotRetryWhenJobHasNoPublishedVersion() {
        FlinkJobRuntimeService flinkJobRuntimeService = mock(FlinkJobRuntimeService.class);
        SchedulerExecutionMapper executionMapper = mock(SchedulerExecutionMapper.class);
        SchedulerNodeExecutionMapper nodeExecutionMapper = mock(SchedulerNodeExecutionMapper.class);
        SchedulerWorkflowVariableMapper workflowVariableMapper = mock(SchedulerWorkflowVariableMapper.class);
        SchedulerExecutionLogService executionLogService = mock(SchedulerExecutionLogService.class);
        SchedulerWorkflowAlertService workflowAlertService = mock(SchedulerWorkflowAlertService.class);
        SchedulerWorkflowRunner runner = new SchedulerWorkflowRunner(
                flinkJobRuntimeService,
                mock(FlinkJobStatusSyncService.class),
                executionMapper,
                nodeExecutionMapper,
                workflowVariableMapper,
                executionLogService,
                new SchedulerWorkflowGraphPolicy(),
                workflowAlertService);

        SchedulerWorkflow workflow = new SchedulerWorkflow();
        workflow.setId(1L);
        workflow.setTenantId(2L);
        workflow.setExecutionMode(EXECUTION_MODE_TOPOLOGY);
        SchedulerExecution execution = new SchedulerExecution();
        execution.setId(10L);
        execution.setTenantId(2L);
        execution.setStatus(EXECUTION_STATUS_RUNNING);
        SchedulerWorkflowNode node = new SchedulerWorkflowNode();
        node.setNodeKey("unpublished_node");
        node.setFlinkJobId(20L);
        node.setMaxRetries(3);
        node.setRetryInterval(60);
        SchedulerNodeExecution nodeExecution = new SchedulerNodeExecution();
        nodeExecution.setId(30L);
        nodeExecution.setExecutionId(10L);
        nodeExecution.setWorkflowId(1L);
        nodeExecution.setNodeKey("unpublished_node");
        nodeExecution.setTenantId(2L);

        when(executionMapper.selectById(10L)).thenReturn(execution);
        when(workflowVariableMapper.selectList(any())).thenReturn(List.of());
        when(flinkJobRuntimeService.startLatestPublishedJobForTenant(eq(20L), eq(2L), any(), any()))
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
        verify(flinkJobRuntimeService, times(1)).startLatestPublishedJobForTenant(eq(20L), eq(2L), any(), any());
        verify(executionLogService, never()).appendNodeExecutionLog(any(), any(), anyString(), eq("NODE_RETRY_SLEEP"), anyString());
    }
}
