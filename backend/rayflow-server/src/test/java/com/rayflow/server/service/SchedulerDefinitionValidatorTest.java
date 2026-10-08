package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.request.scheduler.SchedulerDefinitionRequest;
import com.rayflow.server.model.request.scheduler.SchedulerEdgeRequest;
import com.rayflow.server.model.request.scheduler.SchedulerNodeRequest;
import com.rayflow.server.model.response.scheduler.SchedulerValidationResponse;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class SchedulerDefinitionValidatorTest {

    @Test
    void validatesFlinkJobsByTenantWhenTenantIdProvided() {
        JobService jobService = mock(JobService.class);
        SchedulerDefinitionValidator validator = new SchedulerDefinitionValidator(jobService, mock(ServerConnectionService.class));
        SchedulerDefinitionRequest request = new SchedulerDefinitionRequest();
        SchedulerNodeRequest node = new SchedulerNodeRequest();
        node.setNodeKey("ods_order_events");
        node.setJobId(5L);
        request.setNodes(List.of(node));

        when(jobService.getRequiredForTenant(5L, 1L)).thenReturn(new Job());

        SchedulerValidationResponse response = validator.validate(request, 1L);

        assertTrue(response.getValid());
        verify(jobService).getRequiredForTenant(5L, 1L);
    }

    @Test
    void preservesUnexpectedJobValidationFailure() {
        JobService jobService = mock(JobService.class);
        SchedulerDefinitionValidator validator = new SchedulerDefinitionValidator(jobService, mock(ServerConnectionService.class));
        SchedulerDefinitionRequest request = new SchedulerDefinitionRequest();
        SchedulerNodeRequest node = new SchedulerNodeRequest();
        node.setNodeKey("ods_order_events");
        node.setJobId(5L);
        request.setNodes(List.of(node));
        when(jobService.getRequiredForTenant(5L, 1L))
                .thenThrow(new BusinessException(ResultCode.INTERNAL_ERROR, "缺少租户上下文"));

        SchedulerValidationResponse response = validator.validate(request, 1L);

        assertEquals(List.of("节点 ods_order_events 校验 Flink 作业失败: 缺少租户上下文"), response.getErrors());
    }

    @Test
    void validatesRemoteShellNodeServerAndScript() {
        JobService jobService = mock(JobService.class);
        ServerConnectionService serverConnectionService = mock(ServerConnectionService.class);
        SchedulerDefinitionValidator validator = new SchedulerDefinitionValidator(jobService, serverConnectionService);
        SchedulerNodeRequest node = new SchedulerNodeRequest();
        node.setNodeKey("cleanup_remote_files");
        node.setNodeType("SHELL");
        node.setJobId(5L);
        SchedulerDefinitionRequest request = new SchedulerDefinitionRequest();
        request.setNodes(List.of(node));

        Job shellJob = new Job();
        shellJob.setJobType("SHELL");
        shellJob.setServerConnectionId(9L);
        when(jobService.getRequiredForTenant(5L, 1L)).thenReturn(shellJob);

        when(serverConnectionService.getRequiredForTenant(9L, 1L))
                .thenReturn(new com.rayflow.server.model.entity.ServerConnection());

        SchedulerValidationResponse response = validator.validate(request, 1L);

        assertTrue(response.getValid());
        verify(jobService).getRequiredForTenant(5L, 1L);
        verify(serverConnectionService).getRequiredForTenant(9L, 1L);
    }

    @Test
    void rejectsCyclicWorkflowStructure() {
        SchedulerDefinitionValidator validator = new SchedulerDefinitionValidator(
                mock(JobService.class), mock(ServerConnectionService.class));
        SchedulerDefinitionRequest request = new SchedulerDefinitionRequest();
        SchedulerNodeRequest first = new SchedulerNodeRequest();
        first.setNodeKey("first");
        SchedulerNodeRequest second = new SchedulerNodeRequest();
        second.setNodeKey("second");
        SchedulerEdgeRequest firstToSecond = new SchedulerEdgeRequest();
        firstToSecond.setFromNodeKey("first");
        firstToSecond.setToNodeKey("second");
        SchedulerEdgeRequest secondToFirst = new SchedulerEdgeRequest();
        secondToFirst.setFromNodeKey("second");
        secondToFirst.setToNodeKey("first");
        request.setNodes(List.of(first, second));
        request.setEdges(List.of(firstToSecond, secondToFirst));

        SchedulerValidationResponse response = validator.validateStructure(request);

        assertTrue(response.getErrors().contains("DAG 存在循环依赖"));
    }
}
