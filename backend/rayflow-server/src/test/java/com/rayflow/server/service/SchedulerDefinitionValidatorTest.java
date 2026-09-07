package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.request.scheduler.SchedulerDefinitionRequest;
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
        FlinkJobService flinkJobService = mock(FlinkJobService.class);
        SchedulerDefinitionValidator validator = new SchedulerDefinitionValidator(flinkJobService, mock(ServerConnectionService.class));
        SchedulerDefinitionRequest request = new SchedulerDefinitionRequest();
        SchedulerNodeRequest node = new SchedulerNodeRequest();
        node.setNodeKey("ods_order_events");
        node.setJobId(5L);
        request.setNodes(List.of(node));

        when(flinkJobService.getRequiredForTenant(5L, 1L)).thenReturn(new FlinkJob());

        SchedulerValidationResponse response = validator.validate(request, 1L);

        assertTrue(response.getValid());
        verify(flinkJobService).getRequiredForTenant(5L, 1L);
    }

    @Test
    void preservesUnexpectedJobValidationFailure() {
        FlinkJobService flinkJobService = mock(FlinkJobService.class);
        SchedulerDefinitionValidator validator = new SchedulerDefinitionValidator(flinkJobService, mock(ServerConnectionService.class));
        SchedulerDefinitionRequest request = new SchedulerDefinitionRequest();
        SchedulerNodeRequest node = new SchedulerNodeRequest();
        node.setNodeKey("ods_order_events");
        node.setJobId(5L);
        request.setNodes(List.of(node));
        when(flinkJobService.getRequiredForTenant(5L, 1L))
                .thenThrow(new BusinessException(ResultCode.INTERNAL_ERROR, "缺少租户上下文"));

        SchedulerValidationResponse response = validator.validate(request, 1L);

        assertEquals(List.of("节点 ods_order_events 校验 Flink 作业失败: 缺少租户上下文"), response.getErrors());
    }

    @Test
    void validatesRemoteShellNodeServerAndScript() {
        FlinkJobService flinkJobService = mock(FlinkJobService.class);
        ServerConnectionService serverConnectionService = mock(ServerConnectionService.class);
        SchedulerDefinitionValidator validator = new SchedulerDefinitionValidator(flinkJobService, serverConnectionService);
        SchedulerNodeRequest node = new SchedulerNodeRequest();
        node.setNodeKey("cleanup_remote_files");
        node.setNodeType("SHELL");
        node.setJobId(5L);
        SchedulerDefinitionRequest request = new SchedulerDefinitionRequest();
        request.setNodes(List.of(node));

        FlinkJob shellJob = new FlinkJob();
        shellJob.setJobType("SHELL");
        shellJob.setServerConnectionId(9L);
        when(flinkJobService.getRequiredForTenant(5L, 1L)).thenReturn(shellJob);

        when(serverConnectionService.getRequiredForTenant(9L, 1L))
                .thenReturn(new com.rayflow.server.model.entity.ServerConnection());

        SchedulerValidationResponse response = validator.validate(request, 1L);

        assertTrue(response.getValid());
        verify(flinkJobService).getRequiredForTenant(5L, 1L);
        verify(serverConnectionService).getRequiredForTenant(9L, 1L);
    }
}
