package com.rayflow.server.service;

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
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_RUNNING;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_SKIPPED;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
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
        verify(flinkJobRuntimeService, never()).startJobForTenant(any(), any(), any());
    }
}
