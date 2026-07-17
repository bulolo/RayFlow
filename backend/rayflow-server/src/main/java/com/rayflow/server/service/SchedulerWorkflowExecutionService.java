package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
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
import com.rayflow.server.model.response.scheduler.SchedulerExecutionResponse;
import com.rayflow.server.model.response.scheduler.SchedulerValidationResponse;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.Resource;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executor;
import java.util.concurrent.RejectedExecutionException;

import static com.rayflow.server.model.enums.SchedulerConstants.CONCURRENT_POLICY_SERIAL_RUNS;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_CANCELED;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_FAILED;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_PENDING;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_RETRYING;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_RUNNING;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_SKIPPED;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_SUCCESS;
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
    private final JdbcTemplate jdbcTemplate;
    private final RayflowSchedulerProperties schedulerProperties;

    @Resource(name = "schedulerTaskExecutor")
    private Executor schedulerExecutor;

    @PostConstruct
    public void recoverInterruptedExecutions() {
        List<SchedulerExecution> runningExecutions = executionMapper.selectList(new LambdaQueryWrapper<SchedulerExecution>()
                .eq(SchedulerExecution::getStatus, EXECUTION_STATUS_RUNNING)
                .eq(SchedulerExecution::getOwnerInstanceId, schedulerProperties.instanceId()));
        for (SchedulerExecution execution : runningExecutions) {
            execution.setStatus(EXECUTION_STATUS_FAILED);
            execution.setMessage("后端服务重启，运行实例已中断，请重新运行");
            execution.setFinishedAt(LocalDateTime.now());
            executionMapper.updateById(execution);
            executionLogService.appendExecutionLog(execution, "WARN", "RECOVER_INTERRUPTED", "后端服务重启，运行实例已标记为失败");

            List<SchedulerNodeExecution> activeNodes = nodeExecutionMapper.selectList(new LambdaQueryWrapper<SchedulerNodeExecution>()
                    .eq(SchedulerNodeExecution::getExecutionId, execution.getId())
                    .in(SchedulerNodeExecution::getStatus, EXECUTION_STATUS_PENDING, EXECUTION_STATUS_RUNNING, EXECUTION_STATUS_RETRYING));
            for (SchedulerNodeExecution nodeExecution : activeNodes) {
                nodeExecution.setStatus(EXECUTION_STATUS_SKIPPED);
                nodeExecution.setMessage("后端服务重启，节点未完成");
                nodeExecution.setFinishedAt(LocalDateTime.now());
                nodeExecutionMapper.updateById(nodeExecution);
                executionLogService.appendNodeExecutionLog(execution, nodeExecution, "WARN", "NODE_RECOVER_SKIPPED", "后端服务重启，节点未完成");
            }
        }
    }

    @Transactional
    public SchedulerExecutionResponse runWorkflow(Long workflowId) {
        SchedulerWorkflow workflow = workflowService.getRequired(workflowId);
        return runWorkflowInternal(workflow, "MANUAL", tenantAccessService.requireCurrentUser().getId());
    }

    @Transactional
    public SchedulerExecutionResponse runWorkflowBySchedule(SchedulerWorkflow workflow) {
        return runWorkflowBySchedule(workflow, workflow.getNextRunTime());
    }

    @Transactional
    public SchedulerExecutionResponse runWorkflowBySchedule(SchedulerWorkflow workflow, LocalDateTime scheduledRunTime) {
        return runWorkflowInternal(claimScheduledWorkflow(workflow, scheduledRunTime), "SCHEDULE", workflow.getCreatedBy());
    }

    private SchedulerExecutionResponse runWorkflowInternal(SchedulerWorkflow workflow, String triggerType, Long createdBy) {
        if (workflow == null) {
            return null;
        }
        lockWorkflowRunCreation(workflow);
        SchedulerValidationResponse validation = definitionService.validateCurrentDefinition(workflow.getId(), workflow.getTenantId());
        int nodeCount = countNodes(workflow.getId(), workflow.getTenantId());
        if (!Boolean.TRUE.equals(validation.getValid()) || nodeCount == 0) {
            List<String> errors = new java.util.ArrayList<>(validation.getErrors());
            if (nodeCount == 0) {
                errors.add("工作流没有节点，不能运行");
            }
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), String.join("; ", errors));
        }

        List<SchedulerWorkflowNode> nodes = listNodes(workflow.getId(), workflow.getTenantId());
        List<SchedulerWorkflowEdge> edges = listEdges(workflow.getId(), workflow.getTenantId());
        assertConcurrentPolicy(workflow);
        SchedulerWorkflowVersion latestVersion = latestVersion(workflow.getId(), workflow.getTenantId());
        SchedulerExecution execution = new SchedulerExecution();
        execution.setWorkflowId(workflow.getId());
        execution.setVersionId(latestVersion == null ? null : latestVersion.getId());
        execution.setTriggerType(triggerType);
        execution.setStatus(EXECUTION_STATUS_RUNNING);
        execution.setMessage("调度运行实例已创建，开始按 DAG 拓扑执行 Flink 作业");
        execution.setStartedAt(LocalDateTime.now());
        execution.setOwnerInstanceId(schedulerProperties.instanceId());
        execution.setHeartbeatAt(execution.getStartedAt());
        execution.setTenantId(workflow.getTenantId());
        execution.setCreatedBy(createdBy);
        executionMapper.insert(execution);
        executionLogService.appendExecutionLog(execution, "INFO", "EXECUTION_CREATED", "调度运行实例已创建，开始按 DAG 拓扑执行 Flink 作业");

        Map<String, SchedulerNodeExecution> nodeExecutions = new HashMap<>();
        for (SchedulerWorkflowNode node : nodes) {
            SchedulerNodeExecution nodeExecution = new SchedulerNodeExecution();
            nodeExecution.setExecutionId(execution.getId());
            nodeExecution.setWorkflowId(workflow.getId());
            nodeExecution.setNodeKey(node.getNodeKey());
            nodeExecution.setFlinkJobId(node.getFlinkJobId());
            nodeExecution.setStatus(EXECUTION_STATUS_PENDING);
            nodeExecution.setRetryIndex(0);
            nodeExecution.setTenantId(workflow.getTenantId());
            nodeExecutionMapper.insert(nodeExecution);
            executionLogService.appendNodeExecutionLog(execution, nodeExecution, "INFO", "NODE_PENDING", "节点已进入等待队列");
            nodeExecutions.put(node.getNodeKey(), nodeExecution);
        }

        submitWorkflowExecution(workflow, execution, nodes, edges, nodeExecutions);
        workflow.setLastRunTime(execution.getStartedAt());
        workflow.setNextRunTime(nextRunTime(workflow, execution.getStartedAt()));
        workflowMapper.updateById(workflow);
        return SchedulerExecutionResponse.from(execution);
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
        return schedulerCronService.nextRunTime(workflow.getCron(), baseTime);
    }

    public SchedulerExecutionResponse cancelExecution(Long executionId) {
        SchedulerExecution execution = getExecutionRequired(executionId);
        if (isTerminalExecutionStatus(execution.getStatus())) {
            return SchedulerExecutionResponse.from(execution);
        }
        execution.setStatus(EXECUTION_STATUS_CANCELED);
        execution.setMessage("用户取消运行");
        execution.setFinishedAt(LocalDateTime.now());
        executionMapper.updateById(execution);
        executionLogService.appendExecutionLog(execution, "WARN", "EXECUTION_CANCELED", "用户取消运行");

        List<SchedulerNodeExecution> activeNodes = nodeExecutionMapper.selectList(new LambdaQueryWrapper<SchedulerNodeExecution>()
                .eq(SchedulerNodeExecution::getExecutionId, executionId)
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
        return SchedulerExecutionResponse.from(execution);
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

    public List<SchedulerNodeExecution> listNodeExecutions(Long executionId) {
        getExecutionRequired(executionId);
        return nodeExecutionMapper.selectList(new LambdaQueryWrapper<SchedulerNodeExecution>()
                .eq(SchedulerNodeExecution::getExecutionId, executionId)
                .eq(SchedulerNodeExecution::getTenantId, tenantAccessService.requireCurrentTenantId())
                .orderByAsc(SchedulerNodeExecution::getId));
    }

    public List<SchedulerExecutionLog> listExecutionLogs(Long executionId) {
        getExecutionRequired(executionId);
        return executionLogService.listExecutionLogs(executionId, tenantAccessService.requireCurrentTenantId());
    }

    private void assertConcurrentPolicy(SchedulerWorkflow workflow) {
        if (!CONCURRENT_POLICY_SERIAL_RUNS.equals(workflow.getConcurrentPolicy())) {
            return;
        }
        Long runningCount = countRunningExecutions(workflow);
        if (runningCount != null && runningCount > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "工作流已有运行中的实例，当前并发策略禁止重复运行");
        }
    }

    private Long countRunningExecutions(SchedulerWorkflow workflow) {
        return executionMapper.selectCount(new LambdaQueryWrapper<SchedulerExecution>()
                .eq(SchedulerExecution::getWorkflowId, workflow.getId())
                .eq(SchedulerExecution::getTenantId, workflow.getTenantId())
                .eq(SchedulerExecution::getStatus, EXECUTION_STATUS_RUNNING));
    }

    private void lockWorkflowRunCreation(SchedulerWorkflow workflow) {
        jdbcTemplate.queryForList("SELECT pg_advisory_xact_lock(?)", workflow.getId());
    }

    private void submitWorkflowExecution(
            SchedulerWorkflow workflow,
            SchedulerExecution execution,
            List<SchedulerWorkflowNode> nodes,
            List<SchedulerWorkflowEdge> edges,
            Map<String, SchedulerNodeExecution> nodeExecutions) {
        Runnable task = () -> workflowRunner.execute(workflow, execution, nodes, edges, nodeExecutions);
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
        try {
            schedulerExecutor.execute(task);
        } catch (RejectedExecutionException e) {
            execution.setStatus(EXECUTION_STATUS_FAILED);
            execution.setMessage("调度执行器繁忙，提交后台运行失败");
            execution.setFinishedAt(LocalDateTime.now());
            executionMapper.updateById(execution);
            executionLogService.appendExecutionLog(execution, "ERROR", "EXECUTOR_REJECTED", "调度执行器繁忙，提交后台运行失败");
            workflowRunner.markPendingNodesSkipped(execution, nodeExecutions, "调度执行器繁忙，节点未执行");
            log.warn("Scheduler executor rejected workflow execution: executionId={}", execution.getId());
            if (propagateFailure) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "调度执行器繁忙，请稍后重试");
            }
        }
    }

    private SchedulerExecution getExecutionRequired(Long executionId) {
        SchedulerExecution execution = executionMapper.selectOne(new LambdaQueryWrapper<SchedulerExecution>()
                .eq(SchedulerExecution::getId, executionId)
                .eq(SchedulerExecution::getTenantId, tenantAccessService.requireCurrentTenantId())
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
}
