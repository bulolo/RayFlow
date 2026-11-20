package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.SchedulerExecutionMapper;
import com.rayflow.server.mapper.SchedulerNodeExecutionMapper;
import com.rayflow.server.mapper.SchedulerWorkflowVariableMapper;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobVersion;
import com.rayflow.server.model.entity.SchedulerExecution;
import com.rayflow.server.model.entity.SchedulerNodeExecution;
import com.rayflow.server.model.entity.SchedulerWorkflow;
import com.rayflow.server.model.entity.SchedulerWorkflowEdge;
import com.rayflow.server.model.entity.SchedulerWorkflowNode;
import com.rayflow.server.model.entity.SchedulerWorkflowVariable;
import com.rayflow.server.model.enums.JobStatus;
import com.rayflow.server.support.ThreadSleeper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.Collection;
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
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_RETRYING;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_RUNNING;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_SKIPPED;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_SUCCESS;
import static com.rayflow.server.model.enums.SchedulerConstants.FAILURE_STRATEGY_CONTINUE_NEXT;
import static com.rayflow.server.model.enums.SchedulerConstants.FLINK_STATUS_CANCELED;
import static com.rayflow.server.model.enums.SchedulerConstants.FLINK_STATUS_FAILED;
import static com.rayflow.server.model.enums.SchedulerConstants.FLINK_STATUS_FINISHED;
import static com.rayflow.server.model.enums.SchedulerConstants.FLINK_STATUS_SUSPENDED;
import static com.rayflow.server.model.enums.SchedulerConstants.NODE_EXECUTION_ENABLED_DEFAULT;
import static com.rayflow.server.model.enums.SchedulerConstants.NODE_TYPE_SHELL;
import static com.rayflow.server.model.enums.SchedulerConstants.NODE_TYPE_STARROCKS_SQL;
import static com.rayflow.server.model.enums.SchedulerConstants.TIMEOUT_POLICY_KILL_AND_ALARM;

@Slf4j
@Service
@RequiredArgsConstructor
public class SchedulerWorkflowRunner {

    private final JobRuntimeService jobRuntimeService;
    private final JobService jobService;
    private final JobVersionService jobVersionService;
    private final JobStatusSyncService jobStatusSyncService;
    private final JobAlertService jobAlertService;
    private final SchedulerExecutionMapper executionMapper;
    private final SchedulerNodeExecutionMapper nodeExecutionMapper;
    private final SchedulerWorkflowVariableMapper workflowVariableMapper;
    private final SchedulerExecutionLogService executionLogService;
    private final SchedulerWorkflowGraphPolicy graphPolicy;
    private final SchedulerWorkflowAlertService workflowAlertService;
    private final RemoteShellExecutionService remoteShellExecutionService;
    private final SchedulerStarRocksSqlService schedulerStarRocksSqlService;
    private final VariableService variableService;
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
        if (!claimExecution(execution)) {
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
            if (!isExecutionRunning(execution.getId())) {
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
            if (!isExecutionRunning(execution.getId())) {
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
            String currentStatus = executionStatus(execution.getId());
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
        if (completeExecutionIfRunning(execution)) {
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
            heartbeatExecutions(executionIds);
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
        cancelNodeRuntimeJobQuietly(nodeExecution, null);
    }

    public void cancelNodeRuntimeJobQuietly(SchedulerNodeExecution nodeExecution, String reason) {
        if (NODE_TYPE_SHELL.equals(nodeExecution.getNodeType())) {
            remoteShellExecutionService.cancelExecution(
                    RemoteShellExecutionService.schedulerNodeExecutionKey(nodeExecution.getId()));
            return;
        }
        if (NODE_TYPE_STARROCKS_SQL.equals(nodeExecution.getNodeType())) {
            schedulerStarRocksSqlService.cancelExecution(starRocksNodeExecutionKey(nodeExecution.getId()));
            return;
        }
        try {
            jobRuntimeService.cancelJobForTenant(nodeExecution.getJobId(), nodeExecution.getTenantId(), reason);
        } catch (Exception e) {
            log.warn("Failed to cancel scheduler node runtime job: nodeExecutionId={}, error={}",
                    nodeExecution.getId(), e.getMessage());
        }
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
                assertExecutionRunning(execution.getId());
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
                            executeSingleNodeWithDelays(
                                    execution, node, nodeExecution, workflowVariables,
                                    nodesWithDownstream.contains(nodeKey));
                        } catch (RuntimeException e) {
                            failedCount++;
                            if (!FAILURE_STRATEGY_CONTINUE_NEXT.equals(workflow.getFailureStrategy())) throw e;
                        }
                    } else {
                        running.add(CompletableFuture.supplyAsync(() -> {
                            try {
                                executeSingleNodeWithDelays(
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

    private void executeSingleNode(
            SchedulerExecution execution,
            SchedulerWorkflowNode node,
            SchedulerNodeExecution nodeExecution,
            Map<String, String> workflowVariables) {
        if (NODE_TYPE_SHELL.equals(node.getNodeType())) {
            executeSingleShellNode(execution, node, nodeExecution, workflowVariables);
            return;
        }
        if (NODE_TYPE_STARROCKS_SQL.equals(node.getNodeType())) {
            executeSingleStarRocksSqlNode(execution, node, nodeExecution, workflowVariables);
            return;
        }
        executeSingleFlinkNode(execution, node, nodeExecution, workflowVariables);
    }

    private void executeSingleNodeWithDelays(
            SchedulerExecution execution,
            SchedulerWorkflowNode node,
            SchedulerNodeExecution nodeExecution,
            Map<String, String> workflowVariables,
            boolean hasDownstream) {
        waitNodeDelay(execution, nodeExecution, defaultInt(node.getStartDelaySeconds(), 0),
                "NODE_START_DELAY", "节点启动延迟");
        try {
            executeSingleNode(execution, node, nodeExecution, workflowVariables);
        } finally {
            if (hasDownstream) {
                waitNodeDelay(execution, nodeExecution, defaultInt(node.getDownstreamDelaySeconds(), 0),
                        "NODE_DOWNSTREAM_DELAY", "下游放行延迟");
            }
        }
    }

    private void waitNodeDelay(
            SchedulerExecution execution,
            SchedulerNodeExecution nodeExecution,
            int delaySeconds,
            String eventPrefix,
            String description) {
        if (delaySeconds <= 0) {
            return;
        }
        String message = description + "，等待 " + delaySeconds + " 秒";
        if ("NODE_START_DELAY".equals(eventPrefix)) {
            nodeExecution.setMessage(message);
            nodeExecutionMapper.updateById(nodeExecution);
        }
        executionLogService.appendNodeExecutionLog(execution, nodeExecution, "INFO", eventPrefix, message);
        long deadline = System.nanoTime() + delaySeconds * 1_000_000_000L;
        while (true) {
            assertExecutionRunning(execution.getId());
            long remainingNanos = deadline - System.nanoTime();
            if (remainingNanos <= 0) {
                break;
            }
            long sleepMillis = Math.min(1000L, Math.max(1L, remainingNanos / 1_000_000L));
            ThreadSleeper.sleepOrThrow(sleepMillis, "工作流运行被中断");
        }
        executionLogService.appendNodeExecutionLog(execution, nodeExecution, "INFO", eventPrefix + "_FINISHED",
                description + "结束");
    }

    private void executeSingleStarRocksSqlNode(
            SchedulerExecution execution,
            SchedulerWorkflowNode node,
            SchedulerNodeExecution nodeExecution,
            Map<String, String> workflowVariables) {
        Job job = jobService.getRequiredForTenant(node.getJobId(), execution.getTenantId());
        JobVersion publishedVersion = jobVersionService.latestVersionRequired(job.getId(), execution.getTenantId());
        Job runtimeJob = jobVersionService.readSnapshot(publishedVersion, job);
        executionLogService.appendNodeExecutionLog(execution, nodeExecution, "INFO", "NODE_STARROCKS_SQL_VERSION",
                "使用作业已发布版本 " + publishedVersion.getVersionName() + "（版本 ID " + publishedVersion.getId() + "）");
        String statementType = runtimeJob.getStarrocksStatementType() == null ? "QUERY" : runtimeJob.getStarrocksStatementType();
        int maxRetries = "COMMAND".equals(statementType) ? 0 : Math.max(defaultInt(node.getMaxRetries(), 0), 0);
        RuntimeException lastError = null;
        if ("COMMAND".equals(statementType) && defaultInt(node.getMaxRetries(), 0) > 0) {
            executionLogService.appendNodeExecutionLog(execution, nodeExecution, "WARN", "NODE_RETRY_DISABLED",
                    "StarRocks 数据变更命令不自动重试，以免数据库已提交但客户端超时后重复写入");
        }
        for (int attempt = 0; attempt <= maxRetries; attempt++) {
            assertExecutionRunning(execution.getId());
            nodeExecution.setRetryIndex(attempt);
            nodeExecution.setStatus(EXECUTION_STATUS_RUNNING);
            String startMessage = "COMMAND".equals(statementType)
                    ? "开始执行 StarRocks 数据变更 SQL"
                    : "开始执行 StarRocks SQL 查询";
            nodeExecution.setMessage(attempt == 0 ? startMessage : "开始第 " + attempt + " 次重试：" + startMessage);
            nodeExecution.setStartedAt(LocalDateTime.now());
            nodeExecutionMapper.updateById(nodeExecution);
            executionLogService.appendNodeExecutionLog(execution, nodeExecution, attempt == 0 ? "INFO" : "WARN",
                    attempt == 0 ? "NODE_STARROCKS_SQL_STARTED" : "NODE_RETRYING", nodeExecution.getMessage());
            try {
                SchedulerStarRocksSqlService.QuerySummary result = schedulerStarRocksSqlService.execute(
                        starRocksNodeExecutionKey(nodeExecution.getId()), runtimeJob.getStarrocksConnectionId(), execution.getTenantId(),
                        variableService.renderText(runtimeJob.getContent(), execution.getTenantId(), workflowVariables, true),
                        statementType, defaultInt(node.getTimeoutMinutes(), 0));
                assertExecutionRunning(execution.getId());
                SchedulerResultAssertionEvaluator.Evaluation evaluation = result.command()
                        ? new SchedulerResultAssertionEvaluator.Evaluation(true, "写入成功")
                        : org.springframework.util.StringUtils.hasText(runtimeJob.getStarrocksResultAssertions())
                        ? SchedulerResultAssertionEvaluator.evaluate(result, runtimeJob.getStarrocksResultAssertions(), runtimeJob.getStarrocksAssertionLogic())
                        : new SchedulerResultAssertionEvaluator.Evaluation(true, "查询成功，未配置结果断言");
                boolean failed = !evaluation.passed();
                String countMessage = result.command()
                        ? "StarRocks 写入语句执行完成，影响 " + result.affectedRows() + " 行"
                        : "StarRocks SQL 查询完成，返回 " + (result.truncated() ? "至少 " : "") + result.rowCount() + " 行";
                if (!result.sampleRows().isEmpty()) {
                    executionLogService.appendNodeExecutionLog(execution, nodeExecution, "INFO", "NODE_STARROCKS_SQL_RESULT",
                            countMessage + (result.truncated() ? "（仅展示前 20 行）" : "") + "\n" + String.join("\n", result.sampleRows()));
                } else {
                    executionLogService.appendNodeExecutionLog(execution, nodeExecution, "INFO", "NODE_STARROCKS_SQL_RESULT", countMessage);
                }
                if (failed) {
                    lastError = new BusinessException(ResultCode.BAD_REQUEST.getCode(), "SQL 结果不符合断言：" + evaluation.message());
                    break;
                }
                nodeExecution.setStatus(EXECUTION_STATUS_SUCCESS);
                nodeExecution.setMessage(countMessage + "，" + evaluation.message());
                nodeExecution.setFinishedAt(LocalDateTime.now());
                nodeExecutionMapper.updateById(nodeExecution);
                executionLogService.appendNodeExecutionLog(execution, nodeExecution, "INFO", "NODE_SUCCESS", nodeExecution.getMessage());
                return;
            } catch (RuntimeException e) {
                lastError = e;
            }
            String currentStatus = executionStatus(execution.getId());
            if (!EXECUTION_STATUS_RUNNING.equals(currentStatus)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                        EXECUTION_STATUS_CANCELED.equals(currentStatus) ? "工作流运行已取消" : "工作流运行状态已结束");
            }
            boolean willRetry = attempt < maxRetries;
            nodeExecution.setStatus(willRetry ? EXECUTION_STATUS_RETRYING : EXECUTION_STATUS_FAILED);
            nodeExecution.setMessage(lastError == null ? "StarRocks SQL 节点运行失败" : lastError.getMessage());
            nodeExecution.setFinishedAt(LocalDateTime.now());
            nodeExecutionMapper.updateById(nodeExecution);
            executionLogService.appendNodeExecutionLog(execution, nodeExecution, willRetry ? "WARN" : "ERROR",
                    willRetry ? "NODE_RETRY_WAIT" : "NODE_FAILED", nodeExecution.getMessage());
            if (willRetry) {
                int retryInterval = Math.max(defaultInt(node.getRetryInterval(), 60), 0);
                ThreadSleeper.sleepOrThrow(retryInterval * 1000L, "调度运行被中断");
            }
        }
        throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                lastError == null ? "StarRocks SQL 节点运行失败" : lastError.getMessage());
    }

    private static String starRocksNodeExecutionKey(Long nodeExecutionId) {
        return nodeExecutionId == null ? null : "scheduler-node:" + nodeExecutionId;
    }

    private void executeSingleFlinkNode(
            SchedulerExecution execution,
            SchedulerWorkflowNode node,
            SchedulerNodeExecution nodeExecution,
            Map<String, String> workflowVariables) {
        int maxRetries = Math.max(defaultInt(node.getMaxRetries(), 0), 0);
        RuntimeException lastError = null;
        for (int attempt = 0; attempt <= maxRetries; attempt++) {
            assertExecutionRunning(execution.getId());
            LocalDateTime nodeStartedAt = LocalDateTime.now();
            nodeExecution.setRetryIndex(attempt);
            nodeExecution.setStatus(EXECUTION_STATUS_RUNNING);
            nodeExecution.setMessage(attempt == 0 ? "开始提交 Flink 作业" : "开始第 " + attempt + " 次重试提交 Flink 作业");
            nodeExecution.setStartedAt(LocalDateTime.now());
            nodeExecutionMapper.updateById(nodeExecution);
            executionLogService.appendNodeExecutionLog(execution, nodeExecution, attempt == 0 ? "INFO" : "WARN", attempt == 0 ? "NODE_SUBMITTING" : "NODE_RETRYING", nodeExecution.getMessage());

            try {
                Job runtimeJob = jobRuntimeService.startLatestPublishedJobForTenant(
                        node.getJobId(),
                        execution.getTenantId(),
                        workflowVariables,
                        execution.getCreatedBy(),
                        execution.getTriggerType());
                assertExecutionRunning(execution.getId());
                nodeExecution.setFlinkRuntimeJobId(runtimeJob.getFlinkJobId());
                boolean streamingJob = "STREAMING".equalsIgnoreCase(runtimeJob.getRuntimeMode());
                String runtimeReference = StringUtils.hasText(runtimeJob.getFlinkJobId())
                        ? "Flink Job ID: " + runtimeJob.getFlinkJobId()
                        : StringUtils.hasText(runtimeJob.getK8sDeploymentName())
                                ? "K8s Deployment: " + runtimeJob.getK8sDeploymentName()
                                : "Flink Job ID 尚未分配";
                if (streamingJob) {
                    nodeExecution.setStatus(EXECUTION_STATUS_SUCCESS);
                    nodeExecution.setMessage("Flink 流作业已提交，工作流继续执行；运行状态请在作业列表查看（" + runtimeReference + "）");
                    nodeExecution.setFinishedAt(LocalDateTime.now());
                } else {
                    nodeExecution.setMessage("Flink 批作业已提交，等待运行终态（" + runtimeReference + "）");
                }
                nodeExecutionMapper.updateById(nodeExecution);
                executionLogService.appendNodeExecutionLog(execution, nodeExecution, "INFO",
                        streamingJob ? "NODE_STREAMING_SUBMITTED" : "NODE_SUBMITTED", nodeExecution.getMessage());

                if (streamingJob) {
                    return;
                }

                Job finishedJob = waitForTerminalJobStatus(runtimeJob, node, execution.getId(), execution.getTenantId(), nodeExecution, nodeStartedAt);
                if (FLINK_STATUS_FINISHED.equals(finishedJob.getStatus())) {
                    nodeExecution.setStatus(EXECUTION_STATUS_SUCCESS);
                    String flinkJobId = nodeExecution.getFlinkRuntimeJobId();
                    if (flinkJobId == null || flinkJobId.isBlank()) {
                        flinkJobId = finishedJob.getFlinkJobId();
                    }
                    nodeExecution.setMessage("Flink 作业运行完成: " + flinkJobId);
                    nodeExecution.setFinishedAt(LocalDateTime.now());
                    nodeExecutionMapper.updateById(nodeExecution);
                    executionLogService.appendNodeExecutionLog(execution, nodeExecution, "INFO", "NODE_SUCCESS", nodeExecution.getMessage());
                    return;
                }
                lastError = new BusinessException(
                        ResultCode.BAD_REQUEST.getCode(),
                        "节点 " + node.getJobName() + " 运行失败，Flink 状态: " + finishedJob.getStatus());
            } catch (RuntimeException e) {
                lastError = e;
            }

            String currentStatus = executionStatus(execution.getId());
            if (!EXECUTION_STATUS_RUNNING.equals(currentStatus)) {
                if (EXECUTION_STATUS_CANCELED.equals(currentStatus)
                        && nodeExecution.getFlinkRuntimeJobId() != null) {
                    cancelNodeRuntimeJobQuietly(nodeExecution);
                }
                throw new BusinessException(
                        ResultCode.BAD_REQUEST.getCode(),
                        EXECUTION_STATUS_CANCELED.equals(currentStatus) ? "工作流运行已取消" : "工作流运行状态已结束");
            }

            boolean retryable = isRetryableNodeSubmitError(lastError);
            boolean willRetry = retryable && attempt < maxRetries;
            nodeExecution.setStatus(willRetry ? EXECUTION_STATUS_RETRYING : EXECUTION_STATUS_FAILED);
            nodeExecution.setMessage(lastError == null ? "节点运行失败" : lastError.getMessage());
            nodeExecution.setFinishedAt(LocalDateTime.now());
            nodeExecutionMapper.updateById(nodeExecution);
            executionLogService.appendNodeExecutionLog(execution, nodeExecution, willRetry ? "WARN" : "ERROR", willRetry ? "NODE_RETRY_WAIT" : "NODE_FAILED", nodeExecution.getMessage());

            if (willRetry) {
                int retryInterval = Math.max(defaultInt(node.getRetryInterval(), 60), 0);
                executionLogService.appendNodeExecutionLog(execution, nodeExecution, "INFO", "NODE_RETRY_SLEEP", "等待 " + retryInterval + " 秒后重试");
                ThreadSleeper.sleepOrThrow(retryInterval * 1000L, "调度运行被中断");
            } else if (!retryable) {
                break;
            }
        }

        throw new BusinessException(
                ResultCode.BAD_REQUEST.getCode(),
                lastError == null ? "节点 " + node.getJobName() + " 运行失败" : lastError.getMessage());
    }

    private void executeSingleShellNode(
            SchedulerExecution execution,
            SchedulerWorkflowNode node,
            SchedulerNodeExecution nodeExecution,
            Map<String, String> workflowVariables) {
        int maxRetries = Math.max(defaultInt(node.getMaxRetries(), 0), 0);
        RuntimeException lastError = null;
        LocalDateTime alertStartedAt = null;
        String alertOutput = null;
        Job shellSnapshot = null;
        for (int attempt = 0; attempt <= maxRetries; attempt++) {
            assertExecutionRunning(execution.getId());
            if (alertStartedAt == null) {
                alertStartedAt = LocalDateTime.now();
            }
            nodeExecution.setRetryIndex(attempt);
            nodeExecution.setStatus(EXECUTION_STATUS_RUNNING);
            nodeExecution.setMessage(attempt == 0 ? "开始执行远程 Shell 脚本" : "开始第 " + attempt + " 次重试执行远程 Shell 脚本");
            nodeExecution.setStartedAt(LocalDateTime.now());
            nodeExecutionMapper.updateById(nodeExecution);
            executionLogService.appendNodeExecutionLog(execution, nodeExecution, attempt == 0 ? "INFO" : "WARN",
                    attempt == 0 ? "NODE_SHELL_STARTED" : "NODE_RETRYING", nodeExecution.getMessage());
            try {
                if (shellSnapshot == null) {
                    Job shellJob = jobService.getRequiredForTenant(node.getJobId(), execution.getTenantId());
                    JobVersion publishedVersion = jobVersionService.latestVersionRequired(
                            shellJob.getId(), execution.getTenantId());
                    shellSnapshot = jobVersionService.readSnapshot(publishedVersion, shellJob);
                    if (!NODE_TYPE_SHELL.equalsIgnoreCase(shellSnapshot.getJobType())) {
                        throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Shell 作业最新发布版本的作业类型不匹配");
                    }
                    nodeExecution.setServerConnectionId(shellSnapshot.getServerConnectionId());
                    nodeExecutionMapper.updateById(nodeExecution);
                    executionLogService.appendNodeExecutionLog(execution, nodeExecution, "INFO", "NODE_SHELL_VERSION",
                            "使用 Shell 作业已发布版本 " + publishedVersion.getVersionName()
                                    + "（版本 ID " + publishedVersion.getId() + "）");
                }
                RemoteShellExecutionService.ShellResult result = remoteShellExecutionService.executeScript(
                        RemoteShellExecutionService.schedulerNodeExecutionKey(nodeExecution.getId()),
                        shellSnapshot.getServerConnectionId(), execution.getTenantId(),
                        shellSnapshot.getContent(), shellSnapshot.getShellWorkingDirectory(), workflowVariables,
                        defaultInt(node.getTimeoutMinutes(), 0));
                appendShellOutput(execution, nodeExecution, "STDOUT", result.stdout(), result.stdoutTruncated());
                appendShellOutput(execution, nodeExecution, "STDERR", result.stderr(), result.stderrTruncated());
                alertOutput = shellAlertOutput(result.stdout(), result.stderr());
                assertExecutionRunning(execution.getId());
                if (result.exitCode() == 0) {
                    nodeExecution.setStatus(EXECUTION_STATUS_SUCCESS);
                    nodeExecution.setMessage("远程 Shell 脚本执行成功，退出码 0");
                    nodeExecution.setFinishedAt(LocalDateTime.now());
                    nodeExecutionMapper.updateById(nodeExecution);
                    executionLogService.appendNodeExecutionLog(execution, nodeExecution, "INFO", "NODE_SUCCESS", nodeExecution.getMessage());
                    notifyShellJobAlert(node, execution, JobStatus.FINISHED.value(), alertOutput,
                            alertStartedAt, nodeExecution.getFinishedAt(), shellSnapshot);
                    return;
                }
                lastError = new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                        "节点 " + node.getJobName() + " Shell 脚本执行失败，退出码 " + result.exitCode());
            } catch (RuntimeException e) {
                lastError = e;
                alertOutput = e.getMessage();
            }

            String currentStatus = executionStatus(execution.getId());
            if (!EXECUTION_STATUS_RUNNING.equals(currentStatus)) {
                if (EXECUTION_STATUS_CANCELED.equals(currentStatus)) {
                    notifyShellJobAlert(node, execution, JobStatus.CANCELED.value(), alertOutput,
                            alertStartedAt, LocalDateTime.now(), shellSnapshot);
                }
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                        EXECUTION_STATUS_CANCELED.equals(currentStatus) ? "工作流运行已取消" : "工作流运行状态已结束");
            }
            boolean willRetry = attempt < maxRetries;
            nodeExecution.setStatus(willRetry ? EXECUTION_STATUS_RETRYING : EXECUTION_STATUS_FAILED);
            nodeExecution.setMessage(lastError == null ? "Shell 节点运行失败" : lastError.getMessage());
            nodeExecution.setFinishedAt(LocalDateTime.now());
            nodeExecutionMapper.updateById(nodeExecution);
            executionLogService.appendNodeExecutionLog(execution, nodeExecution, willRetry ? "WARN" : "ERROR",
                    willRetry ? "NODE_RETRY_WAIT" : "NODE_FAILED", nodeExecution.getMessage());
            if (willRetry) {
                int retryInterval = Math.max(defaultInt(node.getRetryInterval(), 60), 0);
                ThreadSleeper.sleepOrThrow(retryInterval * 1000L, "调度运行被中断");
            }
        }
        notifyShellJobAlert(node, execution, JobStatus.FAILED.value(),
                StringUtils.hasText(alertOutput) ? alertOutput : (lastError == null ? null : lastError.getMessage()),
                alertStartedAt, LocalDateTime.now(), shellSnapshot);
        throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                lastError == null ? "节点 " + node.getJobName() + " 运行失败" : lastError.getMessage());
    }

    private void notifyShellJobAlert(
            SchedulerWorkflowNode node,
            SchedulerExecution execution,
            String status,
            String output,
            LocalDateTime startTime,
            LocalDateTime endTime,
            Job shellSnapshot) {
        try {
            Job job = jobService.getRequiredForTenant(node.getJobId(), execution.getTenantId());
            jobAlertService.notifySchedulerShellStatusChange(
                    job, status, output, startTime, endTime, execution.getCreatedBy(), shellSnapshot,
                    execution.getTriggerType());
        } catch (Exception e) {
            log.warn("Failed to send scheduler Shell job alert: workflowId={}, jobId={}, status={}, error={}",
                    execution.getWorkflowId(), node.getJobId(), status, e.getMessage());
        }
    }

    private static String shellAlertOutput(String stdout, String stderr) {
        String output = StringUtils.hasText(stdout) ? stdout.trim() : "";
        if (StringUtils.hasText(stderr)) {
            output = output.isEmpty() ? stderr.trim() : output + "\n" + stderr.trim();
        }
        return output.isEmpty() ? null : output;
    }

    private void appendShellOutput(
            SchedulerExecution execution,
            SchedulerNodeExecution nodeExecution,
            String stream,
            String output,
            boolean truncated) {
        if (output == null || output.isBlank()) {
            return;
        }
        String suffix = truncated ? "\n[输出超过 1 MiB，已截断]" : "";
        executionLogService.appendNodeExecutionLog(execution, nodeExecution,
                "STDERR".equals(stream) ? "WARN" : "INFO", "NODE_SHELL_" + stream, output + suffix);
    }

    private boolean isRetryableNodeSubmitError(RuntimeException error) {
        if (error == null) {
            return true;
        }
        String message = error.getMessage();
        if (message == null) {
            return true;
        }
        return !message.contains("作业还没有发布版本")
                && !message.contains("当前作业存在未发布改动")
                // The remote Gateway may have accepted an INSERT while its
                // operation status is still RUNNING. Retrying here can create
                // a duplicate Flink job; require manual recovery instead.
                && !message.contains("等待 Flink SQL Gateway 执行超时");
    }

    private Job waitForTerminalJobStatus(
            Job job,
            SchedulerWorkflowNode node,
            Long executionId,
            Long tenantId,
            SchedulerNodeExecution nodeExecution,
            LocalDateTime startedAt) {
        int timeoutMinutes = defaultInt(node.getTimeoutMinutes(), 0);
        LocalDateTime deadline = resolveNodeDeadline(startedAt, timeoutMinutes);
        Job current = job;
        while (deadline == null || LocalDateTime.now().isBefore(deadline)) {
            assertExecutionRunning(executionId);
            current = jobStatusSyncService.syncJobStatusForTenant(current, tenantId);
            assertExecutionRunning(executionId);
            if (isTerminalFlinkStatus(current.getStatus())) {
                executionLogService.appendNodeExecutionLog(null, nodeExecution, "INFO", "NODE_FLINK_TERMINAL", "Flink 作业进入终态: " + current.getStatus());
                return current;
            }
            ThreadSleeper.sleepOrThrow(2000L, "调度运行被中断");
        }
        if (TIMEOUT_POLICY_KILL_AND_ALARM.equals(node.getOnTimeout())) {
            cancelNodeRuntimeJobQuietly(nodeExecution);
            executionLogService.appendNodeExecutionLog(null, nodeExecution, "WARN", "NODE_TIMEOUT_KILLED", "节点运行超时，已取消 Flink 作业");
        } else {
            executionLogService.appendNodeExecutionLog(null, nodeExecution, "WARN", "NODE_TIMEOUT_ALARM_ONLY", "节点运行超时，未主动取消 Flink 作业");
        }
        throw new BusinessException(
                ResultCode.BAD_REQUEST.getCode(),
                "节点 " + node.getJobName() + " 运行超时，超过 " + timeoutMinutes + " 分钟未完成");
    }

    private void assertExecutionRunning(Long executionId) {
        SchedulerExecution execution = executionMapper.selectById(executionId);
        if (execution != null && EXECUTION_STATUS_CANCELED.equals(execution.getStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "工作流运行已取消");
        }
        if (execution == null || !EXECUTION_STATUS_RUNNING.equals(execution.getStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "工作流运行状态已结束");
        }
    }

    private String executionStatus(Long executionId) {
        SchedulerExecution execution = executionMapper.selectById(executionId);
        return execution == null ? null : execution.getStatus();
    }

    private boolean isExecutionRunning(Long executionId) {
        return EXECUTION_STATUS_RUNNING.equals(executionStatus(executionId));
    }

    private boolean claimExecution(SchedulerExecution execution) {
        if (execution == null || execution.getId() == null) {
            return false;
        }
        if (!EXECUTION_STATUS_PENDING.equals(execution.getStatus())) {
            return false;
        }
        LocalDateTime now = LocalDateTime.now();
        SchedulerExecution running = new SchedulerExecution();
        running.setStatus(EXECUTION_STATUS_RUNNING);
        running.setMessage("工作流已获得执行线程，开始运行");
        running.setHeartbeatAt(now);
        running.setUpdatedAt(now);
        int updated = executionMapper.update(running, new LambdaUpdateWrapper<SchedulerExecution>()
                .eq(SchedulerExecution::getId, execution.getId())
                .eq(SchedulerExecution::getStatus, EXECUTION_STATUS_PENDING));
        if (updated == 0) {
            return false;
        }
        execution.setStatus(EXECUTION_STATUS_RUNNING);
        execution.setMessage("工作流已获得执行线程，开始运行");
        execution.setHeartbeatAt(now);
        return true;
    }

    private int heartbeatExecutions(Collection<Long> executionIds) {
        if (executionIds == null || executionIds.isEmpty()) {
            return 0;
        }
        LocalDateTime now = LocalDateTime.now();
        SchedulerExecution heartbeat = new SchedulerExecution();
        heartbeat.setHeartbeatAt(now);
        heartbeat.setUpdatedAt(now);
        return executionMapper.update(heartbeat, new LambdaUpdateWrapper<SchedulerExecution>()
                .in(SchedulerExecution::getId, executionIds)
                .in(SchedulerExecution::getStatus, EXECUTION_STATUS_PENDING, EXECUTION_STATUS_RUNNING));
    }

    private boolean completeExecutionIfRunning(SchedulerExecution execution) {
        SchedulerExecution terminal = new SchedulerExecution();
        terminal.setStatus(execution.getStatus());
        terminal.setMessage(execution.getMessage());
        terminal.setFinishedAt(execution.getFinishedAt());
        terminal.setHeartbeatAt(execution.getHeartbeatAt());
        terminal.setUpdatedAt(execution.getFinishedAt());
        return executionMapper.update(terminal, new LambdaUpdateWrapper<SchedulerExecution>()
                .eq(SchedulerExecution::getId, execution.getId())
                .eq(SchedulerExecution::getStatus, EXECUTION_STATUS_RUNNING)) > 0;
    }

    private static boolean isTerminalFlinkStatus(String status) {
        return FLINK_STATUS_FINISHED.equals(status)
                || FLINK_STATUS_FAILED.equals(status)
                || FLINK_STATUS_CANCELED.equals(status)
                || FLINK_STATUS_SUSPENDED.equals(status);
    }

    static LocalDateTime resolveNodeDeadline(LocalDateTime startedAt, int timeoutMinutes) {
        return timeoutMinutes > 0 ? startedAt.plusMinutes(timeoutMinutes) : null;
    }

    private static Integer defaultInt(Integer value, Integer fallback) {
        return value == null ? fallback : value;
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
