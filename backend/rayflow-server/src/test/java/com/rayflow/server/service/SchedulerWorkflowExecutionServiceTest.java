package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.config.properties.RayflowSchedulerProperties;
import com.rayflow.server.mapper.SchedulerExecutionMapper;
import com.rayflow.server.mapper.SchedulerNodeExecutionMapper;
import com.rayflow.server.mapper.SchedulerWorkflowEdgeMapper;
import com.rayflow.server.mapper.SchedulerWorkflowMapper;
import com.rayflow.server.mapper.SchedulerWorkflowNodeMapper;
import com.rayflow.server.mapper.SchedulerWorkflowVersionMapper;
import com.rayflow.server.model.entity.SchedulerExecution;
import com.rayflow.server.model.entity.SchedulerWorkflow;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.LocalDateTime;
import java.util.List;

import static com.rayflow.server.model.enums.SchedulerConstants.WORKFLOW_STATUS_ACTIVE;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class SchedulerWorkflowExecutionServiceTest {

    @Test
    void scheduledRunDoesNotCreateDuplicateExecutionWhenNextRunTimeAlreadyAdvanced() {
        SchedulerWorkflowMapper workflowMapper = mock(SchedulerWorkflowMapper.class);
        SchedulerExecutionMapper executionMapper = mock(SchedulerExecutionMapper.class);
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        SchedulerWorkflowExecutionService service = new SchedulerWorkflowExecutionService(
                mock(TenantAccessService.class),
                mock(SchedulerWorkflowService.class),
                workflowMapper,
                mock(SchedulerWorkflowNodeMapper.class),
                mock(SchedulerWorkflowEdgeMapper.class),
                mock(SchedulerWorkflowVersionMapper.class),
                executionMapper,
                mock(SchedulerNodeExecutionMapper.class),
                mock(SchedulerWorkflowRunner.class),
                mock(SchedulerExecutionLogService.class),
                mock(SchedulerWorkflowDefinitionService.class),
                mock(SchedulerCronService.class),
                mock(SchedulerWorkflowAlertService.class),
                mock(UserService.class),
                jdbcTemplate,
                new RayflowSchedulerProperties("test", 900000),
                new ObjectMapper());
        LocalDateTime dueTime = LocalDateTime.of(2026, 7, 17, 12, 0);
        SchedulerWorkflow staleWorkflow = workflow(1L, dueTime);
        SchedulerWorkflow lockedWorkflow = workflow(1L, dueTime.plusMinutes(5));

        when(jdbcTemplate.queryForList(anyString(), any(Object.class))).thenReturn(List.of());
        when(workflowMapper.selectOne(any())).thenReturn(lockedWorkflow);

        assertNull(service.runWorkflowBySchedule(staleWorkflow, dueTime));
        verify(executionMapper, never()).insert(any(SchedulerExecution.class));
    }

    @Test
    void scheduledRunRequiresPublishedVersion() {
        SchedulerWorkflowMapper workflowMapper = mock(SchedulerWorkflowMapper.class);
        SchedulerExecutionMapper executionMapper = mock(SchedulerExecutionMapper.class);
        SchedulerWorkflowVersionMapper versionMapper = mock(SchedulerWorkflowVersionMapper.class);
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        SchedulerWorkflowExecutionService service = new SchedulerWorkflowExecutionService(
                mock(TenantAccessService.class),
                mock(SchedulerWorkflowService.class),
                workflowMapper,
                mock(SchedulerWorkflowNodeMapper.class),
                mock(SchedulerWorkflowEdgeMapper.class),
                versionMapper,
                executionMapper,
                mock(SchedulerNodeExecutionMapper.class),
                mock(SchedulerWorkflowRunner.class),
                mock(SchedulerExecutionLogService.class),
                mock(SchedulerWorkflowDefinitionService.class),
                mock(SchedulerCronService.class),
                mock(SchedulerWorkflowAlertService.class),
                mock(UserService.class),
                jdbcTemplate,
                new RayflowSchedulerProperties("test", 900000),
                new ObjectMapper());
        LocalDateTime dueTime = LocalDateTime.of(2026, 7, 17, 12, 0);
        SchedulerWorkflow workflow = workflow(1L, dueTime);

        when(jdbcTemplate.queryForList(anyString(), any(Object.class))).thenReturn(List.of());
        when(workflowMapper.selectOne(any())).thenReturn(workflow);
        when(executionMapper.selectCount(any())).thenReturn(0L);
        when(versionMapper.selectOne(any())).thenReturn(null);

        assertThrows(BusinessException.class, () -> service.runWorkflowBySchedule(workflow, dueTime));
        verify(executionMapper, never()).insert(any(SchedulerExecution.class));
    }

    private static SchedulerWorkflow workflow(Long id, LocalDateTime nextRunTime) {
        SchedulerWorkflow workflow = new SchedulerWorkflow();
        workflow.setId(id);
        workflow.setTenantId(10L);
        workflow.setCreatedBy(20L);
        workflow.setStatus(WORKFLOW_STATUS_ACTIVE);
        workflow.setCron("0 0/5 * * * ?");
        workflow.setNextRunTime(nextRunTime);
        return workflow;
    }
}
