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
import com.rayflow.server.model.entity.SchedulerWorkflowVersion;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.response.scheduler.SchedulerDefinitionResponse;
import com.rayflow.server.model.response.scheduler.SchedulerNodeResponse;
import com.rayflow.server.model.response.scheduler.SchedulerValidationResponse;
import com.rayflow.server.model.response.scheduler.SchedulerWorkflowResponse;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executor;

import static com.rayflow.server.model.enums.SchedulerConstants.ALERT_EVENT_FAILED;
import static com.rayflow.server.model.enums.SchedulerConstants.CONCURRENT_POLICY_CONCURRENT;
import static com.rayflow.server.model.enums.SchedulerConstants.CONCURRENT_POLICY_SERIAL_RUNS;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_MODE_SERIAL_QUEUE;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_MODE_TOPOLOGY;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_FAILED;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_PENDING;
import static com.rayflow.server.model.enums.SchedulerConstants.FAILURE_STRATEGY_BLOCK_ALL;
import static com.rayflow.server.model.enums.SchedulerConstants.FAILURE_STRATEGY_CONTINUE_NEXT;
import static com.rayflow.server.model.enums.SchedulerConstants.WORKFLOW_STATUS_ACTIVE;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentCaptor.forClass;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class SchedulerWorkflowExecutionServiceTest {

    @Test
    void stalePendingExecutionIsFailedWithoutStartingQueuedTask() {
        SchedulerWorkflowMapper workflowMapper = mock(SchedulerWorkflowMapper.class);
        SchedulerExecutionMapper executionMapper = mock(SchedulerExecutionMapper.class);
        SchedulerNodeExecutionMapper nodeExecutionMapper = mock(SchedulerNodeExecutionMapper.class);
        SchedulerExecutionLogService executionLogService = mock(SchedulerExecutionLogService.class);
        SchedulerWorkflowAlertService alertService = mock(SchedulerWorkflowAlertService.class);
        SchedulerWorkflowRunner runner = mock(SchedulerWorkflowRunner.class);
        SchedulerWorkflowExecutionService service = new SchedulerWorkflowExecutionService(
                mock(TenantAccessService.class),
                mock(TenantService.class),
                mock(SchedulerWorkflowService.class),
                workflowMapper,
                mock(SchedulerWorkflowNodeMapper.class),
                mock(SchedulerWorkflowEdgeMapper.class),
                mock(SchedulerWorkflowVersionMapper.class),
                executionMapper,
                nodeExecutionMapper,
                runner,
                executionLogService,
                mock(SchedulerWorkflowDefinitionService.class),
                mock(SchedulerCronService.class),
                alertService,
                mock(UserService.class),
                mock(JdbcTemplate.class),
                new RayflowSchedulerProperties("test", 900000),
                new ObjectMapper());
        SchedulerExecution pending = new SchedulerExecution();
        pending.setId(144L);
        pending.setWorkflowId(5L);
        pending.setTenantId(10L);
        pending.setStatus(EXECUTION_STATUS_PENDING);
        pending.setHeartbeatAt(LocalDateTime.now().minusMinutes(20));
        SchedulerExecution failed = new SchedulerExecution();
        failed.setId(144L);
        failed.setWorkflowId(5L);
        failed.setTenantId(10L);
        failed.setStatus(EXECUTION_STATUS_FAILED);

        when(executionMapper.selectList(any())).thenReturn(List.of(), List.of(pending));
        when(executionMapper.update(any(), any())).thenReturn(1);
        when(executionMapper.selectById(144L)).thenReturn(failed);
        when(nodeExecutionMapper.selectList(any())).thenReturn(List.of());

        service.recoverStaleExecutions();

        verify(executionLogService).appendExecutionLog(
                eq(failed), eq("WARN"), eq("RECOVER_STALE_PENDING_EXECUTION"), anyString());
        verify(alertService).notifyTerminalStatus(any(), eq(failed));
        verify(runner, never()).execute(any(), any(), any(), any(), any(), any());
    }

    @Test
    void scheduledRunDoesNotCreateDuplicateExecutionWhenNextRunTimeAlreadyAdvanced() {
        SchedulerWorkflowMapper workflowMapper = mock(SchedulerWorkflowMapper.class);
        SchedulerExecutionMapper executionMapper = mock(SchedulerExecutionMapper.class);
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        SchedulerWorkflowExecutionService service = new SchedulerWorkflowExecutionService(
                mock(TenantAccessService.class),
                mock(TenantService.class),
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
    void scheduledRunDoesNotCreateExecutionWhenTenantIsLocked() {
        SchedulerWorkflowMapper workflowMapper = mock(SchedulerWorkflowMapper.class);
        SchedulerExecutionMapper executionMapper = mock(SchedulerExecutionMapper.class);
        TenantService tenantService = mock(TenantService.class);
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        SchedulerWorkflowExecutionService service = new SchedulerWorkflowExecutionService(
                mock(TenantAccessService.class),
                tenantService,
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
        SchedulerWorkflow workflow = workflow(1L, dueTime);
        Tenant tenant = new Tenant();
        tenant.setId(10L);
        tenant.setLocked(true);

        when(jdbcTemplate.queryForList(anyString(), any(Object.class))).thenReturn(List.of());
        when(workflowMapper.selectOne(any())).thenReturn(workflow);
        when(tenantService.getById(10L)).thenReturn(tenant);

        assertNull(service.runWorkflowBySchedule(workflow, dueTime));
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
                mock(TenantService.class),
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

    @Test
    void publishedRunUsesWorkflowSettingsFromVersionSnapshot() throws Exception {
        SchedulerWorkflowMapper workflowMapper = mock(SchedulerWorkflowMapper.class);
        SchedulerExecutionMapper executionMapper = mock(SchedulerExecutionMapper.class);
        SchedulerNodeExecutionMapper nodeExecutionMapper = mock(SchedulerNodeExecutionMapper.class);
        SchedulerWorkflowVersionMapper versionMapper = mock(SchedulerWorkflowVersionMapper.class);
        SchedulerWorkflowRunner runner = mock(SchedulerWorkflowRunner.class);
        SchedulerWorkflowDefinitionService definitionService = mock(SchedulerWorkflowDefinitionService.class);
        SchedulerCronService schedulerCronService = mock(SchedulerCronService.class);
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        ObjectMapper objectMapper = new ObjectMapper();
        SchedulerWorkflowExecutionService service = new SchedulerWorkflowExecutionService(
                mock(TenantAccessService.class),
                mock(TenantService.class),
                mock(SchedulerWorkflowService.class),
                workflowMapper,
                mock(SchedulerWorkflowNodeMapper.class),
                mock(SchedulerWorkflowEdgeMapper.class),
                versionMapper,
                executionMapper,
                nodeExecutionMapper,
                runner,
                mock(SchedulerExecutionLogService.class),
                definitionService,
                schedulerCronService,
                mock(SchedulerWorkflowAlertService.class),
                mock(UserService.class),
                jdbcTemplate,
                new RayflowSchedulerProperties("test", 900000),
                objectMapper);
        ReflectionTestUtils.setField(service, "schedulerExecutor", (Executor) Runnable::run);

        LocalDateTime dueTime = LocalDateTime.of(2026, 7, 23, 1, 0);
        SchedulerWorkflow currentWorkflow = workflow(1L, dueTime);
        currentWorkflow.setWorkflowName("current");
        currentWorkflow.setExecutionMode(EXECUTION_MODE_TOPOLOGY);
        currentWorkflow.setFailureStrategy(FAILURE_STRATEGY_BLOCK_ALL);
        currentWorkflow.setConcurrentPolicy(CONCURRENT_POLICY_SERIAL_RUNS);
        currentWorkflow.setAlertChannelId(null);
        currentWorkflow.setAlertRule("");

        SchedulerDefinitionResponse snapshot = SchedulerDefinitionResponse.builder()
                .workflow(SchedulerWorkflowResponse.builder()
                        .id(1L)
                        .workflowName("snapshot")
                        .status(WORKFLOW_STATUS_ACTIVE)
                        .executionMode(EXECUTION_MODE_SERIAL_QUEUE)
                        .failureStrategy(FAILURE_STRATEGY_CONTINUE_NEXT)
                        .concurrentPolicy(CONCURRENT_POLICY_CONCURRENT)
                        .alertChannelId(9L)
                        .alertRule(ALERT_EVENT_FAILED)
                        .build())
                .nodes(List.of(SchedulerNodeResponse.builder()
                        .nodeKey("node_a")
                        .flinkJobId(20L)
                        .jobName("job-a")
                        .jobType("SQL")
                        .build()))
                .edges(List.of())
                .variables(List.of())
                .build();
        SchedulerWorkflowVersion version = new SchedulerWorkflowVersion();
        version.setId(100L);
        version.setWorkflowId(1L);
        version.setTenantId(10L);
        version.setVersionNo(1);
        version.setVersionName("V1");
        version.setSnapshotJson(objectMapper.writeValueAsString(snapshot));

        when(jdbcTemplate.queryForList(anyString(), any(Object.class))).thenReturn(List.of());
        when(workflowMapper.selectOne(any())).thenReturn(currentWorkflow);
        when(versionMapper.selectOne(any())).thenReturn(version);
        when(definitionService.validateDefinition(any(), eq(10L))).thenReturn(SchedulerValidationResponse.builder()
                .valid(true)
                .errors(List.of())
                .warnings(List.of())
                .build());
        when(schedulerCronService.nextRunTime(anyString(), any(), any())).thenReturn(dueTime.plusHours(1));

        service.runWorkflowBySchedule(currentWorkflow, dueTime);

        var workflowCaptor = forClass(SchedulerWorkflow.class);
        var executionCaptor = forClass(SchedulerExecution.class);
        verify(runner).execute(
                workflowCaptor.capture(),
                executionCaptor.capture(),
                any(List.class),
                any(List.class),
                any(Map.class),
                any(Map.class));
        SchedulerWorkflow runtimeWorkflow = workflowCaptor.getValue();
        assertEquals("snapshot", runtimeWorkflow.getWorkflowName());
        assertEquals(EXECUTION_MODE_SERIAL_QUEUE, runtimeWorkflow.getExecutionMode());
        assertEquals(FAILURE_STRATEGY_CONTINUE_NEXT, runtimeWorkflow.getFailureStrategy());
        assertEquals(CONCURRENT_POLICY_CONCURRENT, runtimeWorkflow.getConcurrentPolicy());
        assertEquals(9L, runtimeWorkflow.getAlertChannelId());
        assertEquals(ALERT_EVENT_FAILED, runtimeWorkflow.getAlertRule());
        assertEquals(EXECUTION_STATUS_PENDING, executionCaptor.getValue().getStatus());
    }

    @Test
    void publishedRunFallsBackToCurrentSettingsForOldSnapshotWithoutWorkflowFields() throws Exception {
        SchedulerWorkflowMapper workflowMapper = mock(SchedulerWorkflowMapper.class);
        SchedulerExecutionMapper executionMapper = mock(SchedulerExecutionMapper.class);
        SchedulerNodeExecutionMapper nodeExecutionMapper = mock(SchedulerNodeExecutionMapper.class);
        SchedulerWorkflowVersionMapper versionMapper = mock(SchedulerWorkflowVersionMapper.class);
        SchedulerWorkflowRunner runner = mock(SchedulerWorkflowRunner.class);
        SchedulerWorkflowDefinitionService definitionService = mock(SchedulerWorkflowDefinitionService.class);
        SchedulerCronService schedulerCronService = mock(SchedulerCronService.class);
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        ObjectMapper objectMapper = new ObjectMapper();
        SchedulerWorkflowExecutionService service = new SchedulerWorkflowExecutionService(
                mock(TenantAccessService.class),
                mock(TenantService.class),
                mock(SchedulerWorkflowService.class),
                workflowMapper,
                mock(SchedulerWorkflowNodeMapper.class),
                mock(SchedulerWorkflowEdgeMapper.class),
                versionMapper,
                executionMapper,
                nodeExecutionMapper,
                runner,
                mock(SchedulerExecutionLogService.class),
                definitionService,
                schedulerCronService,
                mock(SchedulerWorkflowAlertService.class),
                mock(UserService.class),
                jdbcTemplate,
                new RayflowSchedulerProperties("test", 900000),
                objectMapper);
        ReflectionTestUtils.setField(service, "schedulerExecutor", (Executor) Runnable::run);

        LocalDateTime dueTime = LocalDateTime.of(2026, 7, 23, 1, 0);
        SchedulerWorkflow currentWorkflow = workflow(1L, dueTime);
        currentWorkflow.setWorkflowName("current");
        currentWorkflow.setExecutionMode(EXECUTION_MODE_TOPOLOGY);
        currentWorkflow.setFailureStrategy(FAILURE_STRATEGY_BLOCK_ALL);
        currentWorkflow.setConcurrentPolicy(CONCURRENT_POLICY_SERIAL_RUNS);
        currentWorkflow.setAlertChannelId(9L);
        currentWorkflow.setAlertRule(ALERT_EVENT_FAILED);

        SchedulerWorkflowVersion version = new SchedulerWorkflowVersion();
        version.setId(100L);
        version.setWorkflowId(1L);
        version.setTenantId(10L);
        version.setVersionNo(1);
        version.setVersionName("V1");
        version.setSnapshotJson("""
                {
                  "workflow": {"workflowName": "old-snapshot"},
                  "nodes": [{"nodeKey":"node_a","flinkJobId":20,"jobName":"job-a","jobType":"SQL"}],
                  "edges": [],
                  "variables": []
                }
                """);

        when(jdbcTemplate.queryForList(anyString(), any(Object.class))).thenReturn(List.of());
        when(workflowMapper.selectOne(any())).thenReturn(currentWorkflow);
        when(versionMapper.selectOne(any())).thenReturn(version);
        when(definitionService.validateDefinition(any(), eq(10L))).thenReturn(SchedulerValidationResponse.builder()
                .valid(true)
                .errors(List.of())
                .warnings(List.of())
                .build());
        when(schedulerCronService.nextRunTime(anyString(), any(), any())).thenReturn(dueTime.plusHours(1));

        service.runWorkflowBySchedule(currentWorkflow, dueTime);

        var workflowCaptor = forClass(SchedulerWorkflow.class);
        verify(runner).execute(
                workflowCaptor.capture(),
                any(SchedulerExecution.class),
                any(List.class),
                any(List.class),
                any(Map.class),
                any(Map.class));
        SchedulerWorkflow runtimeWorkflow = workflowCaptor.getValue();
        assertEquals("old-snapshot", runtimeWorkflow.getWorkflowName());
        assertEquals(EXECUTION_MODE_TOPOLOGY, runtimeWorkflow.getExecutionMode());
        assertEquals(FAILURE_STRATEGY_BLOCK_ALL, runtimeWorkflow.getFailureStrategy());
        assertEquals(CONCURRENT_POLICY_SERIAL_RUNS, runtimeWorkflow.getConcurrentPolicy());
        assertEquals(9L, runtimeWorkflow.getAlertChannelId());
        assertEquals(ALERT_EVENT_FAILED, runtimeWorkflow.getAlertRule());
    }

    @Test
    void scheduledTriggerFailureUsesAlertSettingsFromPublishedSnapshot() throws Exception {
        SchedulerWorkflowMapper workflowMapper = mock(SchedulerWorkflowMapper.class);
        SchedulerWorkflowVersionMapper versionMapper = mock(SchedulerWorkflowVersionMapper.class);
        SchedulerWorkflowAlertService alertService = mock(SchedulerWorkflowAlertService.class);
        SchedulerCronService schedulerCronService = mock(SchedulerCronService.class);
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        ObjectMapper objectMapper = new ObjectMapper();
        SchedulerWorkflowExecutionService service = new SchedulerWorkflowExecutionService(
                mock(TenantAccessService.class),
                mock(TenantService.class),
                mock(SchedulerWorkflowService.class),
                workflowMapper,
                mock(SchedulerWorkflowNodeMapper.class),
                mock(SchedulerWorkflowEdgeMapper.class),
                versionMapper,
                mock(SchedulerExecutionMapper.class),
                mock(SchedulerNodeExecutionMapper.class),
                mock(SchedulerWorkflowRunner.class),
                mock(SchedulerExecutionLogService.class),
                mock(SchedulerWorkflowDefinitionService.class),
                schedulerCronService,
                alertService,
                mock(UserService.class),
                jdbcTemplate,
                new RayflowSchedulerProperties("test", 900000),
                objectMapper);

        LocalDateTime dueTime = LocalDateTime.of(2026, 8, 11, 1, 0);
        SchedulerWorkflow currentWorkflow = workflow(1L, dueTime);
        currentWorkflow.setWorkflowName("current");
        currentWorkflow.setAlertChannelId(1L);
        currentWorkflow.setAlertRule("SUCCESS");

        SchedulerDefinitionResponse snapshot = SchedulerDefinitionResponse.builder()
                .workflow(SchedulerWorkflowResponse.builder()
                        .id(1L)
                        .workflowName("published")
                        .alertChannelId(9L)
                        .alertRule("TRIGGER_FAILED")
                        .build())
                .nodes(List.of())
                .edges(List.of())
                .variables(List.of())
                .build();
        SchedulerWorkflowVersion version = new SchedulerWorkflowVersion();
        version.setId(100L);
        version.setWorkflowId(1L);
        version.setTenantId(10L);
        version.setVersionNo(1);
        version.setSnapshotJson(objectMapper.writeValueAsString(snapshot));

        when(jdbcTemplate.queryForList(anyString(), any(Object.class))).thenReturn(List.of());
        when(workflowMapper.selectOne(any())).thenReturn(currentWorkflow);
        when(versionMapper.selectOne(any())).thenReturn(version);
        when(schedulerCronService.nextRunTime(anyString(), any(), any())).thenReturn(dueTime.plusMinutes(5));

        service.recordScheduleTriggerFailure(currentWorkflow, dueTime, "test failure");

        var workflowCaptor = forClass(SchedulerWorkflow.class);
        verify(alertService).notifyTriggerFailure(workflowCaptor.capture(), eq("test failure"));
        assertEquals("published", workflowCaptor.getValue().getWorkflowName());
        assertEquals(9L, workflowCaptor.getValue().getAlertChannelId());
        assertEquals("TRIGGER_FAILED", workflowCaptor.getValue().getAlertRule());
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
