package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.config.properties.RayflowSchedulerProperties;
import com.rayflow.server.mapper.SchedulerExecutionMapper;
import com.rayflow.server.mapper.SchedulerNodeExecutionMapper;
import com.rayflow.server.mapper.SchedulerWorkflowEdgeMapper;
import com.rayflow.server.mapper.SchedulerWorkflowMapper;
import com.rayflow.server.mapper.SchedulerWorkflowNodeMapper;
import com.rayflow.server.mapper.SchedulerWorkflowVersionMapper;
import com.rayflow.server.model.entity.SchedulerExecution;
import com.rayflow.server.model.entity.SchedulerExecutionLog;
import com.rayflow.server.model.entity.SchedulerNodeExecution;
import com.rayflow.server.model.entity.SchedulerWorkflow;
import com.rayflow.server.model.entity.SchedulerWorkflowEdge;
import com.rayflow.server.model.entity.SchedulerWorkflowNode;
import com.rayflow.server.model.entity.SchedulerWorkflowVersion;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.request.scheduler.SchedulerDefinitionRequest;
import com.rayflow.server.model.response.scheduler.SchedulerDefinitionResponse;
import com.rayflow.server.model.response.scheduler.SchedulerEdgeResponse;
import com.rayflow.server.model.response.scheduler.SchedulerExecutionResponse;
import com.rayflow.server.model.response.scheduler.SchedulerNodeResponse;
import com.rayflow.server.model.response.scheduler.SchedulerValidationResponse;
import com.rayflow.server.model.response.scheduler.SchedulerVariableResponse;
import com.rayflow.server.model.response.scheduler.SchedulerWorkflowResponse;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.Resource;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.util.StringUtils;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.Comparator;
import java.util.concurrent.Executor;
import java.util.concurrent.RejectedExecutionException;
import java.util.stream.Collectors;

import static com.rayflow.server.model.enums.SchedulerConstants.CONCURRENT_POLICY_SERIAL_RUNS;
import static com.rayflow.server.model.enums.SchedulerConstants.EDGE_STRATEGY_WAIT_SUCCESS;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_CANCELED;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_FAILED;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_PENDING;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_RETRYING;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_RUNNING;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_SKIPPED;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_SUCCESS;
import static com.rayflow.server.model.enums.SchedulerConstants.NODE_EXECUTION_ENABLED_DEFAULT;
import static com.rayflow.server.model.enums.SchedulerConstants.RUN_MODE_DRAFT;
import static com.rayflow.server.model.enums.SchedulerConstants.RUN_MODE_PUBLISHED;
import static com.rayflow.server.model.enums.SchedulerConstants.TIMEOUT_POLICY_ALARM_ONLY;
import static com.rayflow.server.model.enums.SchedulerConstants.WORKFLOW_STATUS_ACTIVE;

@Slf4j
@Service
@RequiredArgsConstructor
public class SchedulerWorkflowExecutionService {

    private final TenantAccessService tenantAccessService;
    private final SchedulerWorkflowService workflowService;
    private final SchedulerWorkflowMapper workflowMapper;
    private final SchedulerWorkflowNodeMapper nodeMapper;
    private final SchedulerWorkflowEdgeMapper edgeMapper;
    private final SchedulerWorkflowVersionMapper versionMapper;
    private final SchedulerExecutionMapper executionMapper;
    private final SchedulerNodeExecutionMapper nodeExecutionMapper;
    private final SchedulerWorkflowRunner workflowRunner;
    private final SchedulerExecutionLogService executionLogService;
    private final SchedulerWorkflowDefinitionService definitionService;
    private final SchedulerCronService schedulerCronService;
    private final SchedulerWorkflowAlertService workflowAlertService;
    private final UserService userService;
    private final JdbcTemplate jdbcTemplate;
    private final RayflowSchedulerProperties schedulerProperties;
    private final ObjectMapper objectMapper;

    @Resource(name = "schedulerTaskExecutor")
    private Executor schedulerExecutor;

    @PostConstruct
    public void recoverInterruptedExecutions() {
        List<SchedulerExecution> activeExecutions = executionMapper.selectList(new LambdaQueryWrapper<SchedulerExecution>()
                .in(SchedulerExecution::getStatus, EXECUTION_STATUS_PENDING, EXECUTION_STATUS_RUNNING)
                .eq(SchedulerExecution::getOwnerInstanceId, schedulerProperties.instanceId()));
        for (SchedulerExecution execution : activeExecutions) {
            failInterruptedExecution(execution, "后端服务重启，运行实例已中断，请重新运行", "RECOVER_INTERRUPTED");
        }
    }

    @Scheduled(
            fixedDelayString = "${rayflow.scheduler.stale-execution-scan-delay-ms:60000}",
            initialDelayString = "${rayflow.scheduler.stale-execution-scan-initial-delay-ms:60000}")
    public void recoverStaleExecutions() {
        long timeoutMs = Math.max(schedulerProperties.staleExecutionTimeoutMs(), Duration.ofMinutes(15).toMillis());
        LocalDateTime deadline = LocalDateTime.now().minus(Duration.ofMillis(timeoutMs));
        recoverStaleExecutionsByStatus(
                deadline,
                EXECUTION_STATUS_RUNNING,
                "调度运行心跳超时，已标记为失败，请确认 Flink 作业状态后重新运行",
                "RECOVER_STALE_EXECUTION");
        recoverStaleExecutionsByStatus(
                deadline,
                EXECUTION_STATUS_PENDING,
                "调度运行排队超时，已标记为失败，请检查调度执行器负载后重新运行",
                "RECOVER_STALE_PENDING_EXECUTION");
    }

    private void recoverStaleExecutionsByStatus(
            LocalDateTime deadline,
            String expectedStatus,
            String message,
            String eventType) {
        List<SchedulerExecution> staleExecutions = executionMapper.selectList(new LambdaQueryWrapper<SchedulerExecution>()
                .eq(SchedulerExecution::getStatus, expectedStatus)
                .and(wrapper -> wrapper
                        .isNull(SchedulerExecution::getHeartbeatAt)
                        .or()
                        .le(SchedulerExecution::getHeartbeatAt, deadline))
                .last("ORDER BY heartbeat_at ASC NULLS FIRST LIMIT 50"));
        for (SchedulerExecution execution : staleExecutions) {
            try {
                failTimedOutExecution(execution, deadline, expectedStatus, message, eventType);
            } catch (RuntimeException e) {
                log.warn(
                        "Failed to recover stale scheduler execution: executionId={}, status={}, error={}",
                        execution.getId(),
                        expectedStatus,
                        e.getMessage());
            }
        }
    }

    @Transactional
    public SchedulerExecutionResponse runWorkflow(Long workflowId) {
        return runWorkflow(workflowId, RUN_MODE_DRAFT);
    }

    @Transactional
    public SchedulerExecutionResponse runWorkflow(Long workflowId, String mode) {
        SchedulerWorkflow workflow = workflowService.getRequired(workflowId);
        return runWorkflowInternal(workflow, "MANUAL", tenantAccessService.requireCurrentUser().getId(), RUN_MODE_PUBLISHED.equals(mode));
    }

    @Transactional
    public SchedulerExecutionResponse runWorkflowForTenant(Long workflowId, Long tenantId) {
        SchedulerWorkflow workflow = workflowService.getRequiredForTenant(workflowId, tenantId);
        return runWorkflowInternal(workflow, "OPEN_API", null, true);
    }

    @Transactional
    public SchedulerExecutionResponse runWorkflowBySchedule(SchedulerWorkflow workflow) {
        return runWorkflowBySchedule(workflow, workflow.getNextRunTime());
    }

    @Transactional
    public SchedulerExecutionResponse runWorkflowBySchedule(SchedulerWorkflow workflow, LocalDateTime scheduledRunTime) {
        // 工作空间锁只约束经 HTTP 发起的人工变更；系统定时触发继续运行已发布版本。
        return runWorkflowInternal(claimScheduledWorkflow(workflow, scheduledRunTime), "SCHEDULE", workflow.getCreatedBy(), true);
    }

    @Transactional
    public void recordScheduleTriggerFailure(SchedulerWorkflow workflow, LocalDateTime scheduledRunTime, String message) {
        if (workflow == null) {
            return;
        }
        SchedulerWorkflow lockedWorkflow = claimScheduledWorkflow(workflow, scheduledRunTime);
        if (lockedWorkflow == null) {
            return;
        }
        SchedulerExecution execution = new SchedulerExecution();
        execution.setWorkflowId(lockedWorkflow.getId());
        execution.setTriggerType("SCHEDULE");
        execution.setStatus(EXECUTION_STATUS_FAILED);
        execution.setMessage("定时触发失败: " + message);
        execution.setStartedAt(LocalDateTime.now());
        execution.setFinishedAt(execution.getStartedAt());
        execution.setOwnerInstanceId(schedulerProperties.instanceId());
        execution.setHeartbeatAt(execution.getFinishedAt());
        execution.setTenantId(lockedWorkflow.getTenantId());
        execution.setCreatedBy(lockedWorkflow.getCreatedBy());
        executionMapper.insert(execution);
        executionLogService.appendExecutionLog(execution, "ERROR", "SCHEDULE_TRIGGER_FAILED", execution.getMessage());
        lockedWorkflow.setLastRunTime(execution.getStartedAt());
        lockedWorkflow.setNextRunTime(nextRunTime(lockedWorkflow, scheduledRunTime == null ? execution.getStartedAt() : scheduledRunTime));
        workflowMapper.updateById(lockedWorkflow);
        workflowAlertService.notifyTriggerFailure(publishedWorkflowForAlert(lockedWorkflow), message);
    }

    private SchedulerExecutionResponse runWorkflowInternal(SchedulerWorkflow workflow, String triggerType, Long createdBy, boolean usePublishedVersion) {
        if (workflow == null) {
            return null;
        }
        lockWorkflowRunCreation(workflow);
        ExecutionDefinition definition = usePublishedVersion ? publishedDefinition(workflow) : draftDefinition(workflow);
        SchedulerWorkflow executionWorkflow = definition.workflow();
        List<SchedulerWorkflowNode> nodes = definition.nodes();
        List<SchedulerWorkflowEdge> edges = definition.edges();
        definitionService.assertRunnablePublishedJobs(nodes, workflow.getTenantId());
        assertConcurrentPolicy(executionWorkflow);
        SchedulerExecution execution = new SchedulerExecution();
        execution.setWorkflowId(workflow.getId());
        execution.setVersionId(definition.version() == null ? null : definition.version().getId());
        execution.setTriggerType(triggerType);
        execution.setStatus(EXECUTION_STATUS_PENDING);
        execution.setMessage("调度运行实例已创建，等待执行器分配运行线程");
        execution.setStartedAt(LocalDateTime.now());
        execution.setOwnerInstanceId(schedulerProperties.instanceId());
        execution.setHeartbeatAt(execution.getStartedAt());
        execution.setTenantId(workflow.getTenantId());
        execution.setCreatedBy(createdBy);
        executionMapper.insert(execution);
        executionLogService.appendExecutionLog(execution, "INFO", "EXECUTION_CREATED", execution.getMessage());

        Map<String, SchedulerNodeExecution> nodeExecutions = new HashMap<>();
        for (SchedulerWorkflowNode node : nodes) {
            SchedulerNodeExecution nodeExecution = new SchedulerNodeExecution();
            nodeExecution.setExecutionId(execution.getId());
            nodeExecution.setWorkflowId(workflow.getId());
            nodeExecution.setNodeKey(node.getNodeKey());
            nodeExecution.setNodeType(node.getNodeType());
            nodeExecution.setJobId(node.getJobId());
            nodeExecution.setServerConnectionId(node.getServerConnectionId());
            nodeExecution.setStatus(EXECUTION_STATUS_PENDING);
            nodeExecution.setRetryIndex(0);
            nodeExecution.setTenantId(workflow.getTenantId());
            nodeExecutionMapper.insert(nodeExecution);
            executionLogService.appendNodeExecutionLog(execution, nodeExecution, "INFO", "NODE_PENDING", "节点已进入等待队列");
            nodeExecutions.put(node.getNodeKey(), nodeExecution);
        }

        executionLogService.appendExecutionLog(
                execution,
                "INFO",
                usePublishedVersion ? "EXECUTION_VERSION_SELECTED" : "EXECUTION_DRAFT_SELECTED",
                usePublishedVersion
                        ? "本次运行使用发布版本: " + definition.version().getVersionName()
                        : "本次运行使用当前草稿编排");

        submitWorkflowExecution(executionWorkflow, execution, nodes, edges, nodeExecutions, definition.variables());
        workflow.setLastRunTime(execution.getStartedAt());
        workflow.setNextRunTime(nextRunTime(workflow, execution.getStartedAt()));
        workflowMapper.updateById(workflow);
        return SchedulerExecutionResponse.from(execution, creatorName(execution.getCreatedBy()));
    }

    private ExecutionDefinition draftDefinition(SchedulerWorkflow workflow) {
        SchedulerValidationResponse validation = definitionService.validateCurrentDefinition(workflow.getId(), workflow.getTenantId());
        int nodeCount = countNodes(workflow.getId(), workflow.getTenantId());
        if (!Boolean.TRUE.equals(validation.getValid()) || nodeCount == 0) {
            List<String> errors = new java.util.ArrayList<>(validation.getErrors());
            if (nodeCount == 0) {
                errors.add("工作流没有节点，不能运行");
            }
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), String.join("; ", errors));
        }
        return new ExecutionDefinition(
                null,
                workflow,
                listNodes(workflow.getId(), workflow.getTenantId()),
                listEdges(workflow.getId(), workflow.getTenantId()),
                null);
    }

    private ExecutionDefinition publishedDefinition(SchedulerWorkflow workflow) {
        SchedulerWorkflowVersion version = latestVersion(workflow.getId(), workflow.getTenantId());
        if (version == null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "工作流尚未发布版本，不能运行发布版本");
        }
        SchedulerDefinitionResponse snapshot = readSnapshot(version);
        SchedulerWorkflow executionWorkflow = toWorkflowEntity(workflow, snapshot.getWorkflow(), version);
        List<SchedulerWorkflowNode> nodes = safeNodes(snapshot).stream()
                .map(node -> toNodeEntity(executionWorkflow, node))
                .toList();
        List<SchedulerWorkflowEdge> edges = safeEdges(snapshot).stream()
                .map(edge -> toEdgeEntity(executionWorkflow, edge))
                .toList();
        SchedulerDefinitionRequest validationRequest = definitionService.toDefinitionRequest(snapshot);
        SchedulerValidationResponse validation = definitionService.validateDefinition(validationRequest, workflow.getTenantId());
        if (!Boolean.TRUE.equals(validation.getValid()) || nodes.isEmpty()) {
            List<String> errors = new java.util.ArrayList<>(validation.getErrors());
            if (nodes.isEmpty()) {
                errors.add("发布版本没有节点，不能运行");
            }
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), String.join("; ", errors));
        }
        return new ExecutionDefinition(version, executionWorkflow, nodes, edges, toVariableMap(snapshot));
    }

    private SchedulerDefinitionResponse readSnapshot(SchedulerWorkflowVersion version) {
        try {
            return objectMapper.readValue(version.getSnapshotJson(), SchedulerDefinitionResponse.class);
        } catch (JsonProcessingException e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "工作流发布版本快照解析失败");
        }
    }

    private SchedulerWorkflow claimScheduledWorkflow(SchedulerWorkflow workflow, LocalDateTime scheduledRunTime) {
        lockWorkflowRunCreation(workflow);
        SchedulerWorkflow lockedWorkflow = workflowMapper.selectOne(new LambdaQueryWrapper<SchedulerWorkflow>()
                .eq(SchedulerWorkflow::getId, workflow.getId())
                .eq(SchedulerWorkflow::getTenantId, workflow.getTenantId())
                .last("LIMIT 1 FOR UPDATE"));
        if (lockedWorkflow == null
                || !WORKFLOW_STATUS_ACTIVE.equals(lockedWorkflow.getStatus())
                || !StringUtils.hasText(lockedWorkflow.getCron())
                || lockedWorkflow.getNextRunTime() == null) {
            return null;
        }
        if (scheduledRunTime != null && lockedWorkflow.getNextRunTime().isAfter(scheduledRunTime)) {
            return null;
        }
        return lockedWorkflow;
    }

    private LocalDateTime nextRunTime(SchedulerWorkflow workflow, LocalDateTime baseTime) {
        if (!WORKFLOW_STATUS_ACTIVE.equals(workflow.getStatus()) || !StringUtils.hasText(workflow.getCron())) {
            return null;
        }
        return schedulerCronService.nextRunTime(workflow.getCron(), baseTime, workflow.getTimezone());
    }

    public SchedulerExecutionResponse cancelExecution(Long executionId) {
        SchedulerExecution execution = getExecutionRequired(executionId);
        return cancelExecution(execution, true);
    }

    @Transactional
    public SchedulerExecutionResponse cancelExecutionForTenant(Long executionId, Long tenantId) {
        return cancelExecution(getExecutionRequired(executionId, tenantId), false);
    }

    public SchedulerExecutionResponse getExecutionStatusForTenant(Long executionId, Long tenantId) {
        return SchedulerExecutionResponse.from(getExecutionRequired(executionId, tenantId));
    }

    private SchedulerExecutionResponse cancelExecution(SchedulerExecution execution, boolean includeCreator) {
        if (isTerminalExecutionStatus(execution.getStatus())) {
            return includeCreator
                    ? SchedulerExecutionResponse.from(execution, creatorName(execution.getCreatedBy()))
                    : SchedulerExecutionResponse.from(execution);
        }
        execution.setStatus(EXECUTION_STATUS_CANCELED);
        execution.setMessage("用户取消运行");
        execution.setFinishedAt(LocalDateTime.now());
        executionMapper.updateById(execution);
        executionLogService.appendExecutionLog(execution, "WARN", "EXECUTION_CANCELED", "用户取消运行");

        List<SchedulerNodeExecution> activeNodes = nodeExecutionMapper.selectList(new LambdaQueryWrapper<SchedulerNodeExecution>()
                .eq(SchedulerNodeExecution::getExecutionId, execution.getId())
                .eq(SchedulerNodeExecution::getTenantId, execution.getTenantId())
                .in(SchedulerNodeExecution::getStatus, EXECUTION_STATUS_PENDING, EXECUTION_STATUS_RUNNING, EXECUTION_STATUS_RETRYING));
        for (SchedulerNodeExecution nodeExecution : activeNodes) {
            if (EXECUTION_STATUS_RUNNING.equals(nodeExecution.getStatus()) || EXECUTION_STATUS_RETRYING.equals(nodeExecution.getStatus())) {
                workflowRunner.cancelNodeRuntimeJobQuietly(nodeExecution);
                nodeExecution.setStatus(EXECUTION_STATUS_CANCELED);
                nodeExecution.setMessage("用户取消运行，节点已停止");
            } else {
                nodeExecution.setStatus(EXECUTION_STATUS_SKIPPED);
                nodeExecution.setMessage("用户取消运行，节点未执行");
            }
            nodeExecution.setFinishedAt(LocalDateTime.now());
            nodeExecutionMapper.updateById(nodeExecution);
            executionLogService.appendNodeExecutionLog(execution, nodeExecution, "WARN", "NODE_CANCELED", nodeExecution.getMessage());
        }
        workflowAlertService.notifyTerminalStatus(workflowForExecutionAlert(execution), execution);
        return includeCreator
                ? SchedulerExecutionResponse.from(execution, creatorName(execution.getCreatedBy()))
                : SchedulerExecutionResponse.from(execution);
    }

    public IPage<SchedulerExecution> pageExecutions(Page<SchedulerExecution> page, Long workflowId, String status) {
        return executionMapper.selectPage(page, new LambdaQueryWrapper<SchedulerExecution>()
                .eq(SchedulerExecution::getTenantId, tenantAccessService.requireCurrentTenantId())
                .eq(workflowId != null, SchedulerExecution::getWorkflowId, workflowId)
                .eq(StringUtils.hasText(status), SchedulerExecution::getStatus, status)
                .orderByDesc(SchedulerExecution::getId));
    }

    public List<SchedulerExecution> listExecutions(Long workflowId, String status) {
        return executionMapper.selectList(new LambdaQueryWrapper<SchedulerExecution>()
                .eq(SchedulerExecution::getTenantId, tenantAccessService.requireCurrentTenantId())
                .eq(workflowId != null, SchedulerExecution::getWorkflowId, workflowId)
                .eq(StringUtils.hasText(status), SchedulerExecution::getStatus, status)
                .orderByDesc(SchedulerExecution::getId));
    }

    public Page<SchedulerExecutionResponse> pageExecutionResponses(Page<SchedulerExecution> page, Long workflowId, String status) {
        IPage<SchedulerExecution> executions = pageExecutions(page, workflowId, status);
        Map<Long, String> creatorNames = creatorNames(executions.getRecords());
        Page<SchedulerExecutionResponse> responsePage = new Page<>(executions.getCurrent(), executions.getSize(), executions.getTotal());
        responsePage.setRecords(executions.getRecords().stream()
                .map(execution -> SchedulerExecutionResponse.from(execution, creatorNames.get(execution.getCreatedBy())))
                .toList());
        return responsePage;
    }

    public List<SchedulerExecutionResponse> listExecutionResponses(Long workflowId, String status) {
        List<SchedulerExecution> executions = listExecutions(workflowId, status);
        Map<Long, String> creatorNames = creatorNames(executions);
        return executions.stream()
                .map(execution -> SchedulerExecutionResponse.from(execution, creatorNames.get(execution.getCreatedBy())))
                .toList();
    }

    public List<SchedulerNodeExecution> listNodeExecutions(Long executionId) {
        SchedulerExecution execution = getExecutionRequired(executionId);
        List<SchedulerNodeExecution> rows = nodeExecutionMapper.selectList(new LambdaQueryWrapper<SchedulerNodeExecution>()
                .eq(SchedulerNodeExecution::getExecutionId, executionId)
                .eq(SchedulerNodeExecution::getTenantId, tenantAccessService.requireCurrentTenantId())
                .orderByAsc(SchedulerNodeExecution::getId));
        Map<String, Integer> workflowOrder = workflowNodeOrder(execution);
        return rows.stream()
                .sorted(Comparator
                        .comparingInt((SchedulerNodeExecution row) -> workflowOrder.getOrDefault(row.getNodeKey(), Integer.MAX_VALUE))
                        .thenComparing(SchedulerNodeExecution::getId, Comparator.nullsLast(Comparator.naturalOrder())))
                .toList();
    }

    /** Uses the immutable version snapshot so later workflow edits cannot reorder old logs. */
    private Map<String, Integer> workflowNodeOrder(SchedulerExecution execution) {
        Map<String, Integer> order = new HashMap<>();
        if (execution == null || execution.getVersionId() == null) return order;
        SchedulerWorkflowVersion version = versionMapper.selectById(execution.getVersionId());
        if (version == null || !StringUtils.hasText(version.getSnapshotJson())) return order;
        try {
            JsonNode snapshot = objectMapper.readTree(version.getSnapshotJson());
            JsonNode nodes = snapshot.path("nodes");
            if (nodes.isArray()) {
                List<String> nodeKeys = new ArrayList<>();
                for (int index = 0; index < nodes.size(); index++) {
                    String nodeKey = nodes.get(index).path("nodeKey").asText(null);
                    if (StringUtils.hasText(nodeKey)) {
                        nodeKeys.add(nodeKey);
                        order.putIfAbsent(nodeKey, index);
                    }
                }
                Map<String, List<String>> outgoing = new LinkedHashMap<>();
                Map<String, Integer> indegree = new HashMap<>();
                nodeKeys.forEach(key -> { outgoing.put(key, new ArrayList<>()); indegree.put(key, 0); });
                JsonNode edges = snapshot.path("edges");
                if (edges.isArray()) {
                    for (JsonNode edge : edges) {
                        String from = edge.path("fromNodeKey").asText(null);
                        String to = edge.path("toNodeKey").asText(null);
                        if (outgoing.containsKey(from) && outgoing.containsKey(to) && outgoing.get(from).add(to)) {
                            indegree.put(to, indegree.get(to) + 1);
                        }
                    }
                }
                ArrayDeque<String> ready = new ArrayDeque<>();
                nodeKeys.forEach(key -> { if (indegree.get(key) == 0) ready.add(key); });
                Map<String, Integer> topologyOrder = new LinkedHashMap<>();
                while (!ready.isEmpty()) {
                    String key = ready.removeFirst();
                    topologyOrder.put(key, topologyOrder.size());
                    for (String next : outgoing.get(key)) {
                        indegree.put(next, indegree.get(next) - 1);
                        if (indegree.get(next) == 0) ready.addLast(next);
                    }
                }
                nodeKeys.forEach(key -> topologyOrder.putIfAbsent(key, topologyOrder.size()));
                order.clear();
                order.putAll(topologyOrder);
            }
        } catch (JsonProcessingException e) {
            log.warn("Failed to parse workflow version node order: executionId={}, versionId={}", execution.getId(), execution.getVersionId(), e);
        }
        return order;
    }

    public List<SchedulerExecutionLog> listExecutionLogs(Long executionId) {
        getExecutionRequired(executionId);
        return executionLogService.listExecutionLogs(executionId, tenantAccessService.requireCurrentTenantId());
    }

    private void assertConcurrentPolicy(SchedulerWorkflow workflow) {
        if (!CONCURRENT_POLICY_SERIAL_RUNS.equals(workflow.getConcurrentPolicy())) {
            return;
        }
        Long activeCount = countActiveExecutions(workflow);
        if (activeCount != null && activeCount > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "工作流已有运行中的实例，当前并发策略禁止重复运行");
        }
    }

    private Long countActiveExecutions(SchedulerWorkflow workflow) {
        return executionMapper.selectCount(new LambdaQueryWrapper<SchedulerExecution>()
                .eq(SchedulerExecution::getWorkflowId, workflow.getId())
                .eq(SchedulerExecution::getTenantId, workflow.getTenantId())
                .in(SchedulerExecution::getStatus, EXECUTION_STATUS_PENDING, EXECUTION_STATUS_RUNNING));
    }

    private void lockWorkflowRunCreation(SchedulerWorkflow workflow) {
        jdbcTemplate.queryForList("SELECT pg_advisory_xact_lock(?)", workflow.getId());
    }

    private void failInterruptedExecution(SchedulerExecution execution, String message, String eventType) {
        if (execution == null || execution.getId() == null) {
            return;
        }
        LocalDateTime finishedAt = LocalDateTime.now();
        SchedulerExecution failed = new SchedulerExecution();
        failed.setStatus(EXECUTION_STATUS_FAILED);
        failed.setMessage(message);
        failed.setFinishedAt(finishedAt);
        failed.setHeartbeatAt(finishedAt);
        failed.setUpdatedAt(finishedAt);
        int updated = executionMapper.update(failed, new LambdaUpdateWrapper<SchedulerExecution>()
                .eq(SchedulerExecution::getId, execution.getId())
                .in(SchedulerExecution::getStatus, EXECUTION_STATUS_PENDING, EXECUTION_STATUS_RUNNING));
        if (updated == 0) {
            return;
        }
        SchedulerExecution latest = executionMapper.selectById(execution.getId());
        if (latest == null) {
            return;
        }
        executionLogService.appendExecutionLog(latest, "WARN", eventType, message);

        failActiveNodes(latest, message);
        workflowAlertService.notifyTerminalStatus(workflowForExecutionAlert(latest), latest);
    }

    private void failTimedOutExecution(
            SchedulerExecution execution,
            LocalDateTime deadline,
            String expectedStatus,
            String message,
            String eventType) {
        LocalDateTime finishedAt = LocalDateTime.now();
        SchedulerExecution failed = new SchedulerExecution();
        failed.setStatus(EXECUTION_STATUS_FAILED);
        failed.setMessage(message);
        failed.setFinishedAt(finishedAt);
        failed.setHeartbeatAt(finishedAt);
        failed.setUpdatedAt(finishedAt);
        int updated = executionMapper.update(failed, new LambdaUpdateWrapper<SchedulerExecution>()
                .eq(SchedulerExecution::getId, execution.getId())
                .eq(SchedulerExecution::getStatus, expectedStatus)
                .and(wrapper -> wrapper
                        .isNull(SchedulerExecution::getHeartbeatAt)
                        .or()
                        .le(SchedulerExecution::getHeartbeatAt, deadline)));
        if (updated == 0) {
            return;
        }
        SchedulerExecution latest = executionMapper.selectById(execution.getId());
        if (latest == null) {
            return;
        }
        executionLogService.appendExecutionLog(latest, "WARN", eventType, message);
        failActiveNodes(latest, message);
        workflowAlertService.notifyTerminalStatus(workflowForExecutionAlert(latest), latest);
    }

    private void failActiveNodes(SchedulerExecution execution, String message) {
        List<SchedulerNodeExecution> activeNodes = nodeExecutionMapper.selectList(new LambdaQueryWrapper<SchedulerNodeExecution>()
                .eq(SchedulerNodeExecution::getExecutionId, execution.getId())
                .in(SchedulerNodeExecution::getStatus, EXECUTION_STATUS_PENDING, EXECUTION_STATUS_RUNNING, EXECUTION_STATUS_RETRYING));
        for (SchedulerNodeExecution nodeExecution : activeNodes) {
            if (EXECUTION_STATUS_RUNNING.equals(nodeExecution.getStatus()) || EXECUTION_STATUS_RETRYING.equals(nodeExecution.getStatus())) {
                workflowRunner.cancelNodeRuntimeJobQuietly(nodeExecution);
            }
            nodeExecution.setStatus(EXECUTION_STATUS_SKIPPED);
            nodeExecution.setMessage(message);
            nodeExecution.setFinishedAt(LocalDateTime.now());
            nodeExecutionMapper.updateById(nodeExecution);
            executionLogService.appendNodeExecutionLog(execution, nodeExecution, "WARN", "NODE_RECOVER_SKIPPED", message);
        }
    }

    private SchedulerWorkflow workflowById(Long workflowId, Long tenantId) {
        return workflowMapper.selectOne(new LambdaQueryWrapper<SchedulerWorkflow>()
                .eq(SchedulerWorkflow::getId, workflowId)
                .eq(SchedulerWorkflow::getTenantId, tenantId)
                .last("LIMIT 1"));
    }

    private SchedulerWorkflow workflowForExecutionAlert(SchedulerExecution execution) {
        if (execution == null) {
            return null;
        }
        SchedulerWorkflow current = workflowById(execution.getWorkflowId(), execution.getTenantId());
        if (execution.getVersionId() == null) {
            return current;
        }
        SchedulerWorkflowVersion version = versionMapper.selectOne(new LambdaQueryWrapper<SchedulerWorkflowVersion>()
                .eq(SchedulerWorkflowVersion::getId, execution.getVersionId())
                .eq(SchedulerWorkflowVersion::getWorkflowId, execution.getWorkflowId())
                .eq(SchedulerWorkflowVersion::getTenantId, execution.getTenantId())
                .last("LIMIT 1"));
        if (version == null) {
            return current;
        }
        SchedulerDefinitionResponse snapshot = readSnapshot(version);
        return toWorkflowEntity(current, snapshot.getWorkflow(), version);
    }

    private SchedulerWorkflow publishedWorkflowForAlert(SchedulerWorkflow current) {
        if (current == null) {
            return null;
        }
        SchedulerWorkflowVersion version = latestVersion(current.getId(), current.getTenantId());
        if (version == null) {
            return null;
        }
        SchedulerDefinitionResponse snapshot = readSnapshot(version);
        return toWorkflowEntity(current, snapshot.getWorkflow(), version);
    }

    private String creatorName(Long userId) {
        if (userId == null) {
            return null;
        }
        return userDisplayNames(Set.of(userId)).get(userId);
    }

    private Map<Long, String> creatorNames(List<SchedulerExecution> executions) {
        return userDisplayNames(executions.stream()
                .map(SchedulerExecution::getCreatedBy)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet()));
    }

    private Map<Long, String> userDisplayNames(Set<Long> userIds) {
        if (userIds.isEmpty()) {
            return Map.of();
        }
        return userService.listByIds(userIds).stream()
                .collect(Collectors.toMap(User::getId, SchedulerWorkflowExecutionService::displayName, (left, right) -> left));
    }

    private static String displayName(User user) {
        return StringUtils.hasText(user.getNickname()) ? user.getNickname() : user.getUsername();
    }

    private void submitWorkflowExecution(
            SchedulerWorkflow workflow,
            SchedulerExecution execution,
            List<SchedulerWorkflowNode> nodes,
            List<SchedulerWorkflowEdge> edges,
            Map<String, SchedulerNodeExecution> nodeExecutions,
            Map<String, String> workflowVariables) {
        Runnable task = () -> workflowRunner.execute(workflow, execution, nodes, edges, nodeExecutions, workflowVariables);
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    submitWorkflowExecutionNow(task, execution, nodeExecutions, false);
                }
            });
            return;
        }
        submitWorkflowExecutionNow(task, execution, nodeExecutions, true);
    }

    private void submitWorkflowExecutionNow(
            Runnable task,
            SchedulerExecution execution,
            Map<String, SchedulerNodeExecution> nodeExecutions,
            boolean propagateFailure) {
        Runnable trackedTask = () -> {
            try {
                task.run();
            } finally {
                workflowRunner.untrackExecution(execution.getId());
            }
        };
        workflowRunner.trackExecution(execution.getId());
        try {
            schedulerExecutor.execute(trackedTask);
        } catch (RejectedExecutionException e) {
            workflowRunner.untrackExecution(execution.getId());
            LocalDateTime finishedAt = LocalDateTime.now();
            execution.setStatus(EXECUTION_STATUS_FAILED);
            execution.setMessage("调度执行器繁忙，提交后台运行失败");
            execution.setFinishedAt(finishedAt);
            execution.setHeartbeatAt(finishedAt);
            int updated = executionMapper.update(execution, new LambdaUpdateWrapper<SchedulerExecution>()
                    .eq(SchedulerExecution::getId, execution.getId())
                    .eq(SchedulerExecution::getStatus, EXECUTION_STATUS_PENDING));
            if (updated == 0) {
                log.info("Skip rejected scheduler execution update because its state changed: executionId={}", execution.getId());
                return;
            }
            executionLogService.appendExecutionLog(execution, "ERROR", "EXECUTOR_REJECTED", "调度执行器繁忙，提交后台运行失败");
            workflowRunner.markPendingNodesSkipped(execution, nodeExecutions, "调度执行器繁忙，节点未执行");
            workflowAlertService.notifyTerminalStatus(workflowForExecutionAlert(execution), execution);
            log.warn("Scheduler executor rejected workflow execution: executionId={}", execution.getId());
            if (propagateFailure) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "调度执行器繁忙，请稍后重试");
            }
        } catch (RuntimeException e) {
            workflowRunner.untrackExecution(execution.getId());
            throw e;
        }
    }

    private SchedulerExecution getExecutionRequired(Long executionId) {
        return getExecutionRequired(executionId, tenantAccessService.requireCurrentTenantId());
    }

    private SchedulerExecution getExecutionRequired(Long executionId, Long tenantId) {
        SchedulerExecution execution = executionMapper.selectOne(new LambdaQueryWrapper<SchedulerExecution>()
                .eq(SchedulerExecution::getId, executionId)
                .eq(SchedulerExecution::getTenantId, tenantId)
                .last("LIMIT 1"));
        if (execution == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return execution;
    }

    private static boolean isTerminalExecutionStatus(String status) {
        return EXECUTION_STATUS_SUCCESS.equals(status)
                || EXECUTION_STATUS_FAILED.equals(status)
                || EXECUTION_STATUS_CANCELED.equals(status);
    }

    private int countNodes(Long workflowId, Long tenantId) {
        return Math.toIntExact(nodeMapper.selectCount(new LambdaQueryWrapper<SchedulerWorkflowNode>()
                .eq(SchedulerWorkflowNode::getWorkflowId, workflowId)
                .eq(SchedulerWorkflowNode::getTenantId, tenantId)));
    }

    private List<SchedulerWorkflowNode> listNodes(Long workflowId, Long tenantId) {
        return nodeMapper.selectList(new LambdaQueryWrapper<SchedulerWorkflowNode>()
                .eq(SchedulerWorkflowNode::getWorkflowId, workflowId)
                .eq(SchedulerWorkflowNode::getTenantId, tenantId)
                .orderByAsc(SchedulerWorkflowNode::getId));
    }

    private List<SchedulerWorkflowEdge> listEdges(Long workflowId, Long tenantId) {
        return edgeMapper.selectList(new LambdaQueryWrapper<SchedulerWorkflowEdge>()
                .eq(SchedulerWorkflowEdge::getWorkflowId, workflowId)
                .eq(SchedulerWorkflowEdge::getTenantId, tenantId)
                .orderByAsc(SchedulerWorkflowEdge::getId));
    }

    private SchedulerWorkflowVersion latestVersion(Long workflowId, Long tenantId) {
        return versionMapper.selectOne(new LambdaQueryWrapper<SchedulerWorkflowVersion>()
                .eq(SchedulerWorkflowVersion::getWorkflowId, workflowId)
                .eq(SchedulerWorkflowVersion::getTenantId, tenantId)
                .orderByDesc(SchedulerWorkflowVersion::getVersionNo)
                .last("LIMIT 1"));
    }

    private SchedulerWorkflowNode toNodeEntity(SchedulerWorkflow workflow, SchedulerNodeResponse response) {
        SchedulerWorkflowNode node = new SchedulerWorkflowNode();
        node.setWorkflowId(workflow.getId());
        node.setNodeKey(response.getNodeKey());
        node.setNodeType(response.getNodeType());
        node.setJobId(response.getJobId());
        node.setServerConnectionId(response.getServerConnectionId());
        node.setStarRocksConnectionId(response.getStarRocksConnectionId());
        node.setSql(response.getSql());
        node.setExecutionMode(response.getExecutionMode());
        try {
            node.setResultAssertions(objectMapper.writeValueAsString(response.getResultAssertions()));
        } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
            throw new IllegalStateException("工作流节点断言快照无法序列化", e);
        }
        node.setAssertionLogic(response.getAssertionLogic());
        node.setShellScript(response.getShellScript());
        node.setShellWorkingDirectory(response.getShellWorkingDirectory());
        node.setJobName(response.getJobName());
        node.setJobType(response.getJobType());
        node.setMaxRetries(defaultInt(response.getMaxRetries(), 0));
        node.setRetryInterval(defaultInt(response.getRetryInterval(), 60));
        node.setTimeoutMinutes(defaultInt(response.getTimeoutMinutes(), 0));
        node.setOnTimeout(defaultString(response.getOnTimeout(), TIMEOUT_POLICY_ALARM_ONLY));
        node.setExecutionEnabled(defaultBoolean(response.getExecutionEnabled(), NODE_EXECUTION_ENABLED_DEFAULT));
        node.setPositionX(defaultInt(response.getPositionX(), 40));
        node.setPositionY(defaultInt(response.getPositionY(), 80));
        node.setTenantId(workflow.getTenantId());
        return node;
    }

    private SchedulerWorkflowEdge toEdgeEntity(SchedulerWorkflow workflow, SchedulerEdgeResponse response) {
        SchedulerWorkflowEdge edge = new SchedulerWorkflowEdge();
        edge.setWorkflowId(workflow.getId());
        edge.setFromNodeKey(response.getFromNodeKey());
        edge.setToNodeKey(response.getToNodeKey());
        edge.setStrategy(defaultString(response.getStrategy(), EDGE_STRATEGY_WAIT_SUCCESS));
        edge.setTenantId(workflow.getTenantId());
        return edge;
    }

    private SchedulerWorkflow toWorkflowEntity(SchedulerWorkflow fallback, SchedulerWorkflowResponse response, SchedulerWorkflowVersion version) {
        if (fallback == null) {
            return null;
        }
        if (response == null) {
            return fallback;
        }
        JsonNode workflowNode = workflowSnapshotNode(version);
        SchedulerWorkflow workflow = new SchedulerWorkflow();
        workflow.setId(fallback.getId());
        workflow.setWorkflowName(defaultString(response.getWorkflowName(), fallback.getWorkflowName()));
        workflow.setDescription(response.getDescription());
        workflow.setCron(response.getCron());
        workflow.setPeriod(response.getPeriod());
        workflow.setTimezone(defaultString(response.getTimezone(), fallback.getTimezone()));
        workflow.setStatus(defaultString(response.getStatus(), fallback.getStatus()));
        workflow.setExecutionMode(fieldPresent(workflowNode, "executionMode") ? defaultString(response.getExecutionMode(), fallback.getExecutionMode()) : fallback.getExecutionMode());
        workflow.setFailureStrategy(fieldPresent(workflowNode, "failureStrategy") ? defaultString(response.getFailureStrategy(), fallback.getFailureStrategy()) : fallback.getFailureStrategy());
        workflow.setConcurrentPolicy(fieldPresent(workflowNode, "concurrentPolicy") ? defaultString(response.getConcurrentPolicy(), fallback.getConcurrentPolicy()) : fallback.getConcurrentPolicy());
        workflow.setAlertChannelId(fieldPresent(workflowNode, "alertChannelId") ? response.getAlertChannelId() : fallback.getAlertChannelId());
        workflow.setAlertRule(fieldPresent(workflowNode, "alertRule") ? response.getAlertRule() : fallback.getAlertRule());
        workflow.setLastRunTime(fallback.getLastRunTime());
        workflow.setNextRunTime(fallback.getNextRunTime());
        workflow.setTenantId(fallback.getTenantId());
        workflow.setCreatedBy(fallback.getCreatedBy());
        workflow.setCreatedAt(fallback.getCreatedAt());
        workflow.setUpdatedAt(fallback.getUpdatedAt());
        workflow.setDeleted(fallback.getDeleted());
        return workflow;
    }

    private JsonNode workflowSnapshotNode(SchedulerWorkflowVersion version) {
        if (version == null || !StringUtils.hasText(version.getSnapshotJson())) {
            return null;
        }
        try {
            return objectMapper.readTree(version.getSnapshotJson()).path("workflow");
        } catch (Exception e) {
            return null;
        }
    }

    private static boolean fieldPresent(JsonNode node, String fieldName) {
        return node != null && node.has(fieldName);
    }

    private Map<String, String> toVariableMap(SchedulerDefinitionResponse snapshot) {
        Map<String, String> variables = new HashMap<>();
        safeVariables(snapshot).forEach(variable -> variables.put(variable.getVariableKey(), variable.getVariableValue()));
        return variables;
    }

    private static List<SchedulerNodeResponse> safeNodes(SchedulerDefinitionResponse snapshot) {
        return snapshot == null || snapshot.getNodes() == null ? List.of() : snapshot.getNodes();
    }

    private static List<SchedulerEdgeResponse> safeEdges(SchedulerDefinitionResponse snapshot) {
        return snapshot == null || snapshot.getEdges() == null ? List.of() : snapshot.getEdges();
    }

    private static List<SchedulerVariableResponse> safeVariables(SchedulerDefinitionResponse snapshot) {
        return snapshot == null || snapshot.getVariables() == null ? List.of() : snapshot.getVariables();
    }

    private static String defaultString(String value, String fallback) {
        return StringUtils.hasText(value) ? value.trim() : fallback;
    }

    private static Integer defaultInt(Integer value, Integer fallback) {
        return value == null ? fallback : value;
    }

    private static Boolean defaultBoolean(Boolean value, Boolean fallback) {
        return value == null ? fallback : value;
    }

    private record ExecutionDefinition(
            SchedulerWorkflowVersion version,
            SchedulerWorkflow workflow,
            List<SchedulerWorkflowNode> nodes,
            List<SchedulerWorkflowEdge> edges,
            Map<String, String> variables) {
    }
}
