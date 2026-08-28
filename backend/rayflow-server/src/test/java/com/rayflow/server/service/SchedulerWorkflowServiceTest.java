package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.config.properties.RayflowCoreProperties;
import com.rayflow.server.mapper.SchedulerExecutionMapper;
import com.rayflow.server.mapper.SchedulerNodeExecutionMapper;
import com.rayflow.server.mapper.SchedulerWorkflowNodeMapper;
import com.rayflow.server.mapper.SchedulerWorkflowVersionMapper;
import com.rayflow.server.model.entity.SchedulerWorkflow;
import com.rayflow.server.model.request.scheduler.SchedulerWorkflowRequest;
import com.rayflow.server.model.response.scheduler.SchedulerValidationResponse;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class SchedulerWorkflowServiceTest {

    @Test
    void creatingActiveWorkflowIsBlockedBeforePersistence() {
        TenantAccessService tenantAccessService = mock(TenantAccessService.class);
        SchedulerWorkflowVersionMapper versionMapper = mock(SchedulerWorkflowVersionMapper.class);
        when(tenantAccessService.requireCurrentTenantId()).thenReturn(1L);
        SchedulerWorkflowService service = service(
                tenantAccessService,
                mock(SchedulerWorkflowDefinitionService.class),
                versionMapper);
        SchedulerWorkflowRequest request = new SchedulerWorkflowRequest();
        request.setWorkflowName("active-without-version");
        request.setStatus("ACTIVE");

        assertThrows(BusinessException.class, () -> service.createWorkflow(request));
        verifyNoInteractions(versionMapper);
    }

    @Test
    void publishingWorkflowRequiresRunnablePublishedJobs() {
        SchedulerWorkflowDefinitionService definitionService = mock(SchedulerWorkflowDefinitionService.class);
        SchedulerWorkflowVersionMapper versionMapper = mock(SchedulerWorkflowVersionMapper.class);
        SchedulerWorkflowService service = spy(service(
                mock(TenantAccessService.class), definitionService, versionMapper));
        SchedulerWorkflow workflow = new SchedulerWorkflow();
        workflow.setId(21L);
        workflow.setTenantId(1L);
        SchedulerValidationResponse validation = SchedulerValidationResponse.builder()
                .valid(true)
                .errors(List.of())
                .warnings(List.of())
                .build();

        doReturn(workflow).when(service).getRequired(21L);
        doReturn(validation).when(service).validateCurrentDefinition(21L);
        when(definitionService.countNodes(21L)).thenReturn(1);
        doThrow(BusinessException.class)
                .when(definitionService).assertPublishableCurrentDefinition(21L, 1L);

        assertThrows(BusinessException.class, () -> service.publishVersion(21L, null));
        verifyNoInteractions(versionMapper);
    }

    private static SchedulerWorkflowService service(
            TenantAccessService tenantAccessService,
            SchedulerWorkflowDefinitionService definitionService,
            SchedulerWorkflowVersionMapper versionMapper) {
        return new SchedulerWorkflowService(
                tenantAccessService,
                definitionService,
                versionMapper,
                mock(SchedulerExecutionMapper.class),
                mock(SchedulerNodeExecutionMapper.class),
                mock(SchedulerWorkflowNodeMapper.class),
                mock(SchedulerExecutionLogService.class),
                mock(ObjectMapper.class),
                new RayflowCoreProperties("Asia/Shanghai", "EE", null, "test", null),
                mock(SchedulerCronService.class),
                mock(UserService.class));
    }
}
