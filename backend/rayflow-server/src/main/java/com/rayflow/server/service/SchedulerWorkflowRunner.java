package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.SchedulerNodeExecutionMapper;
import com.rayflow.server.mapper.SchedulerWorkflowVariableMapper;
import com.rayflow.server.model.entity.SchedulerExecution;
import com.rayflow.server.model.entity.SchedulerNodeExecution;
import com.rayflow.server.model.entity.SchedulerWorkflow;
import com.rayflow.server.model.entity.SchedulerWorkflowEdge;
import com.rayflow.server.model.entity.SchedulerWorkflowNode;
import com.rayflow.server.model.entity.SchedulerWorkflowVariable;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_MODE_SERIAL_QUEUE;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_CANCELED;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_FAILED;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_PENDING;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_RUNNING;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_SKIPPED;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_SUCCESS;
import static com.rayflow.server.model.enums.SchedulerConstants.FAILURE_STRATEGY_CONTINUE_NEXT;
import static com.rayflow.server.model.enums.SchedulerConstants.NODE_EXECUTION_ENABLED_DEFAULT;

@Slf4j
@Service
@RequiredArgsConstructor
public class SchedulerWorkflowRunner {

    private final SchedulerExecutionState executionState;
    private final SchedulerNodeExecutor nodeExecutor;
    private final SchedulerNodeExecutionMapper nodeExecutionMapper;
    private final SchedulerWorkflowVariableMapper workflowVariableMapper;
    private final SchedulerExecutionLogService executionLogService;
    private final SchedulerWorkflowGraphPolicy graphPolicy;
    private final SchedulerWorkflowAlertService workflowAlertService;
    private final Set<Long> trackedExecutionIds = ConcurrentHashMap.newKeySet();

    public void execute(
            SchedulerWorkflow workflow,
            SchedulerExecution execution,
            List<SchedulerWorkflowNode> nodes,
            List<SchedulerWorkflowEdge> edges,
            Map<String, SchedulerNodeExecution> nodeExecutions) {
        execute(workflow, execution, nodes, edges, nodeExecutions, null);
    }

    public void execute(
            SchedulerWorkflow workflow,
            SchedulerExecution execution,
            List<SchedulerWorkflowNode> nodes,
            List<SchedulerWorkflowEdge> edges,
            Map<String, SchedulerNodeExecution> nodeExecutions,
            Map<String, String> workflowVariables) {
        if (!executionState.claim(execution)) {
            log.info("Skip scheduler execution because it is no longer pending: executionId={}", execution.getId());
            return;
        }
        executeClaimed(workflow, execution, nodes, edges, nodeExecutions, workflowVariables);
    }

    private void executeClaimed(
            SchedulerWorkflow workflow,
            SchedulerExecution execution,
            List<SchedulerWorkflowNode> nodes,
            List<SchedulerWorkflowEdge> edges,
            Map<String, SchedulerNodeExecution> nodeExecutions,
            Map<String, String> workflowVariables) {
        try {
            executionLogService.appendExecutionLog(execution, "INFO", "EXECUTION_STARTED", "工作流开始执行，节点数: " + nodes.size());
            if (!executionState.isRunning(execution.getId())) {
                return;
            }
            ExecutionOutcome outcome = executeDagNodes(
                    workflow,
                    execution,
                    nodes,
                    edges,
                    nodeExecutions,
                    workflowVariables == null ? loadWorkflowVariables(workflow) : workflowVariables);
            execution.setHeartbeatAt(LocalDateTime.now());
            if (!executionState.isRunning(execution.getId())) {
                return;
            }
            if (outcome.failedCount() > 0) {
                execution.setStatus(EXECUTION_STATUS_FAILED);
                execution.setMessage(buildFailureSummary(
                        outcome.failedCount(), outcome.skippedCount(), nodes, nodeExecutions));
                executionLogService.appendExecutionLog(execution, "ERROR", "EXECUTION_FAILED", execution.getMessage());
            } else {
                execution.setStatus(EXECUTION_STATUS_SUCCESS);
                execution.setMessage(outcome.skippedCount() > 0
                        ? "工作流运行成功，已跳过未满足依赖条件的节点 " + outcome.skippedCount() + " 个"
                        : "工作流运行成功，所有节点已按依赖完成");
                executionLogService.appendExecutionLog(execution, "INFO", "EXECUTION_SUCCESS", execution.getMessage());
            }
        } catch (Exception e) {
            String currentStatus = executionState.status(execution.getId());
            if (EXECUTION_STATUS_CANCELED.equals(currentStatus)) {
                executionLogService.appendExecutionLog(execution, "WARN", "EXECUTION_CANCELED_AFTER_ERROR", "工作流异常后检测到已取消: " + e.getMessage());
                return;
            }
            if (!EXECUTION_STATUS_RUNNING.equals(currentStatus)) {
                log.info("Stop scheduler runner after execution became terminal: executionId={}", execution.getId());
                return;
            }
            markPendingNodesSkipped(execution, nodeExecutions, "工作流失败阻断，节点未执行");
            execution.setStatus(EXECUTION_STATUS_FAILED);
            execution.setMessage("工作流运行失败: " + e.getMessage());
            executionLogService.appendExecutionLog(execution, "ERROR", "EXECUTION_FAILED", execution.getMessage());
            log.warn("Scheduler workflow execution failed: executionId={}, error={}", execution.getId(), e.getMessage());
        }

        execution.setFinishedAt(LocalDateTime.now());
        execution.setHeartbeatAt(execution.getFinishedAt());
        if (executionState.completeIfRunning(execution)) {
            workflowAlertService.notifyTerminalStatus(workflow, execution);
        }
    }

    @Scheduled(
            fixedDelayString = "${rayflow.scheduler.heartbeat-interval-ms:5000}",
            scheduler = "schedulerHeartbeatTaskScheduler")
    public void heartbeatTrackedExecutions() {
        List<Long> executionIds = List.copyOf(trackedExecutionIds);
        if (executionIds.isEmpty()) {
            return;
        }
        try {
            executionState.heartbeat(executionIds);
        } catch (RuntimeException e) {
            log.warn("Failed to heartbeat scheduler executions: count={}, error={}", executionIds.size(), e.getMessage());
        }
    }

    void trackExecution(Long executionId) {
        if (executionId != null) {
            trackedExecutionIds.add(executionId);
        }
    }

    void untrackExecution(Long executionId) {
        if (executionId != null) {
            trackedExecutionIds.remove(executionId);
        }
    }

    public void markPendingNodesSkipped(SchedulerExecution execution, Map<String, SchedulerNodeExecution> nodeExecutions, String message) {
        for (SchedulerNodeExecution nodeExecution : nodeExecutions.values()) {
            if (EXECUTION_STATUS_PENDING.equals(nodeExecution.getStatus())) {
                markNodeSkipped(nodeExecution, message);
                executionLogService.appendNodeExecutionLog(execution, nodeExecution, "WARN", "NODE_SKIPPED", message);
            }
        }
    }

    public void cancelNodeRuntimeJobQuietly(SchedulerNodeExecution nodeExecution) {
        nodeExecutor.cancelNodeRuntimeJobQuietly(nodeExecution);
    }

    public void cancelNodeRuntimeJobQuietly(SchedulerNodeExecution nodeExecution, String reason) {
        nodeExecutor.cancelNodeRuntimeJobQuietly(nodeExecution, reason);
    }

    private ExecutionOutcome executeDagNodes(
            SchedulerWorkflow workflow,
            SchedulerExecution execution,
            List<SchedulerWorkflowNode> nodes,
            List<SchedulerWorkflowEdge> edges,
            Map<String, SchedulerNodeExecution> nodeExecutions,
            Map<String, String> workflowVariables) {
        Map<String, SchedulerWorkflowNode> nodeByKey = new HashMap<>();
        for (SchedulerWorkflowNode node : nodes) {
            nodeByKey.put(node.getNodeKey(), node);
        }
        Set<String> nodesWithDownstream = edges.stream()
                .filter(edge -> edge != null && StringUtils.hasText(edge.getFromNodeKey()))
                .map(SchedulerWorkflowEdge::getFromNodeKey)
                .collect(java.util.stream.Collectors.toSet());
        int failedCount = 0;
        int skippedCount = 0;
        boolean serialQueue = EXECUTION_MODE_SERIAL_QUEUE.equals(workflow.getExecutionMode());
        List<String> executionOrder = serialQueue
                ? nodes.stream().map(SchedulerWorkflowNode::getNodeKey).toList()
                : graphPolicy.topologicalOrder(nodes, edges);
        Map<String, Integer> levels = new HashMap<>();
        if (!serialQueue) {
            for (String nodeKey : executionOrder) {
                int level = 0;
                for (SchedulerWorkflowEdge edge : edges) {
                    if (edge != null && nodeKey.equals(edge.getToNodeKey())) {
                        level = Math.max(level, levels.getOrDefault(edge.getFromNodeKey(), 0) + 1);
                    }
                }
                levels.put(nodeKey, level);
            }
        }
        Map<Integer, List<String>> batches = new java.util.TreeMap<>();
        for (String nodeKey : executionOrder) {
            batches.computeIfAbsent(serialQueue ? batches.size() : levels.getOrDefault(nodeKey, 0), ignored -> new java.util.ArrayList<>()).add(nodeKey);
        }
        ExecutorService parallelExecutor = serialQueue ? null : Executors.newFixedThreadPool(Math.max(1, nodes.size()));
        try {
            for (List<String> batch : batches.values()) {
                executionState.requireRunning(execution.getId());
                List<CompletableFuture<RuntimeException>> running = new java.util.ArrayList<>();
                for (String nodeKey : batch) {
                    SchedulerWorkflowNode node = nodeByKey.get(nodeKey);
                    SchedulerNodeExecution nodeExecution = nodeExecutions.get(nodeKey);
                    if (node == null || nodeExecution == null) {
                        throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "调度节点不存在: " + nodeKey);
                    }
                    if (!serialQueue && !graphPolicy.dependenciesSatisfied(
                            nodeKey, edges, nodeExecutions,
                            FAILURE_STRATEGY_CONTINUE_NEXT.equals(workflow.getFailureStrategy()))) {
                        markNodeSkipped(nodeExecution, "依赖条件未满足，节点跳过执行");
                        executionLogService.appendNodeExecutionLog(execution, nodeExecution, "WARN", "NODE_SKIPPED", "依赖条件未满足，节点跳过执行");
                        skippedCount++;
                        continue;
                    }
                    if (!defaultBoolean(node.getExecutionEnabled(), NODE_EXECUTION_ENABLED_DEFAULT)) {
                        markNodeSkipped(nodeExecution, "节点已设置为禁止执行，本次自动跳过");
                        executionLogService.appendNodeExecutionLog(execution, nodeExecution, "INFO", "NODE_DISABLED_SKIPPED", "节点已设置为禁止执行，本次自动跳过");
                        skippedCount++;
                        continue;
                    }
                    if (serialQueue) {
                        try {
                            nodeExecutor.executeWithDelays(
                                    execution, node, nodeExecution, workflowVariables,
                                    nodesWithDownstream.contains(nodeKey));
                        } catch (RuntimeException e) {
                            failedCount++;
                            if (!FAILURE_STRATEGY_CONTINUE_NEXT.equals(workflow.getFailureStrategy())) throw e;
                        }
                    } else {
                        running.add(CompletableFuture.supplyAsync(() -> {
                            try {
                                nodeExecutor.executeWithDelays(
                                        execution, node, nodeExecution, workflowVariables,
                                        nodesWithDownstream.contains(nodeKey));
                                return null;
                            } catch (RuntimeException e) {
                                return e;
                            }
                        }, parallelExecutor));
                    }
                }
                for (CompletableFuture<RuntimeException> future : running) {
                    RuntimeException failure = future.join();
                    if (failure != null) {
                        failedCount++;
                        if (!FAILURE_STRATEGY_CONTINUE_NEXT.equals(workflow.getFailureStrategy())) {
                            throw failure;
                        }
                    }
                }
            }
        } finally {
            if (parallelExecutor != null) parallelExecutor.shutdown();
        }
        return new ExecutionOutcome(failedCount, skippedCount);
    }

    private void markNodeSkipped(SchedulerNodeExecution nodeExecution, String message) {
        nodeExecution.setStatus(EXECUTION_STATUS_SKIPPED);
        nodeExecution.setMessage(message);
        nodeExecution.setFinishedAt(LocalDateTime.now());
        nodeExecutionMapper.updateById(nodeExecution);
    }

    private static Boolean defaultBoolean(Boolean value, Boolean fallback) {
        return value == null ? fallback : value;
    }

    private Map<String, String> loadWorkflowVariables(SchedulerWorkflow workflow) {
        Map<String, String> variables = new HashMap<>();
        workflowVariableMapper.selectList(new LambdaQueryWrapper<SchedulerWorkflowVariable>()
                        .eq(SchedulerWorkflowVariable::getWorkflowId, workflow.getId())
                        .eq(SchedulerWorkflowVariable::getTenantId, workflow.getTenantId())
                        .orderByAsc(SchedulerWorkflowVariable::getId))
                .forEach(variable -> variables.put(variable.getVariableKey(), variable.getVariableValue()));
        return variables;
    }

    private record ExecutionOutcome(int failedCount, int skippedCount) {
    }

    static String buildFailureSummary(
            int failedCount,
            int skippedCount,
            List<SchedulerWorkflowNode> nodes,
            Map<String, SchedulerNodeExecution> nodeExecutions) {
        String summary = "工作流运行结束，失败节点 " + failedCount + " 个，跳过节点 " + skippedCount + " 个";
        if (failedCount <= 0 || nodes == null || nodeExecutions == null) {
            return summary;
        }

        List<SchedulerWorkflowNode> failedNodes = nodes.stream()
                .filter(node -> {
                    SchedulerNodeExecution nodeExecution = nodeExecutions.get(node.getNodeKey());
                    return nodeExecution != null && EXECUTION_STATUS_FAILED.equals(nodeExecution.getStatus());
                })
                .toList();
        if (failedNodes.isEmpty()) {
            return summary;
        }

        String details = failedNodes.stream()
                .limit(5)
                .map(node -> {
                    SchedulerNodeExecution nodeExecution = nodeExecutions.get(node.getNodeKey());
                    String label = StringUtils.hasText(node.getJobName())
                            ? node.getJobName() : node.getNodeKey();
                    String message = StringUtils.hasText(nodeExecution.getMessage())
                            ? nodeExecution.getMessage().replace('\n', ' ').trim() : "节点运行失败";
                    if (message.length() > 240) {
                        message = message.substring(0, 237) + "...";
                    }
                    return label + "：" + message;
                })
                .reduce((left, right) -> left + "；" + right)
                .orElse("");
        String remaining = failedNodes.size() > 5 ? "；另有 " + (failedNodes.size() - 5) + " 个失败节点，详见运行日志" : "";
        return summary + "；失败详情：" + details + remaining;
    }
}
