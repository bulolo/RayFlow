package com.rayflow.server.service;

import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.request.scheduler.SchedulerDefinitionRequest;
import com.rayflow.server.model.request.scheduler.SchedulerNodeRequest;
import com.rayflow.server.model.response.scheduler.SchedulerValidationResponse;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class SchedulerDefinitionValidatorTest {

    @Test
    void validatesFlinkJobsByTenantWhenTenantIdProvided() {
        FlinkJobService flinkJobService = mock(FlinkJobService.class);
        SchedulerDefinitionValidator validator = new SchedulerDefinitionValidator(flinkJobService);
        SchedulerDefinitionRequest request = new SchedulerDefinitionRequest();
        SchedulerNodeRequest node = new SchedulerNodeRequest();
        node.setNodeKey("ods_order_events");
        node.setFlinkJobId(5L);
        request.setNodes(List.of(node));

        when(flinkJobService.getRequiredForTenant(5L, 1L)).thenReturn(new FlinkJob());

        SchedulerValidationResponse response = validator.validate(request, 1L);

        assertTrue(response.getValid());
        verify(flinkJobService).getRequiredForTenant(5L, 1L);
    }
}
