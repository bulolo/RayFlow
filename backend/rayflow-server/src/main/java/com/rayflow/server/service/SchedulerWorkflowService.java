package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.SchedulerExecutionMapper;
import com.rayflow.server.mapper.SchedulerNodeExecutionMapper;
import com.rayflow.server.mapper.SchedulerWorkflowEdgeMapper;
import com.rayflow.server.mapper.SchedulerWorkflowMapper;
import com.rayflow.server.mapper.SchedulerWorkflowNodeMapper;
import com.rayflow.server.mapper.SchedulerWorkflowVariableMapper;
import com.rayflow.server.mapper.SchedulerWorkflowVersionMapper;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.SchedulerExecution;
import com.rayflow.server.model.entity.SchedulerNodeExecution;
import com.rayflow.server.model.entity.SchedulerWorkflow;
import com.rayflow.server.model.entity.SchedulerWorkflowEdge;
import com.rayflow.server.model.entity.SchedulerWorkflowNode;
import com.rayflow.server.model.entity.SchedulerWorkflowVariable;
import com.rayflow.server.model.entity.SchedulerWorkflowVersion;
import com.rayflow.server.model.request.scheduler.SchedulerDefinitionRequest;
import com.rayflow.server.model.request.scheduler.SchedulerEdgeRequest;
import com.rayflow.server.model.request.scheduler.SchedulerNodeRequest;
import com.rayflow.server.model.request.scheduler.SchedulerVariableRequest;
import com.rayflow.server.model.request.scheduler.SchedulerWorkflowRequest;
import com.rayflow.server.model.response.scheduler.SchedulerDefinitionResponse;
import com.rayflow.server.model.response.scheduler.SchedulerEdgeResponse;
import com.rayflow.server.model.response.scheduler.SchedulerExecutionResponse;
import com.rayflow.server.model.response.scheduler.SchedulerNodeResponse;
import com.rayflow.server.model.response.scheduler.SchedulerValidationResponse;
import com.rayflow.server.model.response.scheduler.SchedulerVariableResponse;
import com.rayflow.server.model.response.scheduler.SchedulerVersionResponse;
import com.rayflow.server.model.response.scheduler.SchedulerWorkflowResponse;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

@Slf4j
@Service
@RequiredArgsConstructor
public class SchedulerWorkflowService extends ServiceImpl<SchedulerWorkflowMapper, SchedulerWorkflow> {

    private final TenantAccessService tenantAccessService;
    private final FlinkJobService flinkJobService;
    private final SchedulerWorkflowNodeMapper nodeMapper;
    private final SchedulerWorkflowEdgeMapper edgeMapper;
    private final SchedulerWorkflowVariableMapper variableMapper;
    private final SchedulerWorkflowVersionMapper versionMapper;
    private final SchedulerExecutionMapper executionMapper;
    private final SchedulerNodeExecutionMapper nodeExecutionMapper;
    private final ObjectMapper objectMapper;
    private final ExecutorService schedulerExecutor = Executors.newFixedThreadPool(4);

    @PostConstruct
    public void recoverInterruptedExecutions() {
        List<SchedulerExecution> runningExecutions = executionMapper.selectList(new LambdaQueryWrapper<SchedulerExecution>()
                .eq(SchedulerExecution::getStatus, "RUNNING"));
        for (SchedulerExecution execution : runningExecutions) {
            execution.setStatus("FAILED");
            execution.setMessage("后端服务重启，运行实例已中断，请重新运行");
            execution.setFinishedAt(LocalDateTime.now());
            executionMapper.updateById(execution);

            List<SchedulerNodeExecution> activeNodes = nodeExecutionMapper.selectList(new LambdaQueryWrapper<SchedulerNodeExecution>()
                    .eq(SchedulerNodeExecution::getExecutionId, execution.getId())
                    .in(SchedulerNodeExecution::getStatus, "PENDING", "RUNNING", "RETRYING"));
            for (SchedulerNodeExecution nodeExecution : activeNodes) {
                nodeExecution.setStatus("SKIPPED");
                nodeExecution.setMessage("后端服务重启，节点未完成");
                nodeExecution.setFinishedAt(LocalDateTime.now());
                nodeExecutionMapper.updateById(nodeExecution);
            }
        }
    }

    @PreDestroy
    public void shutdownSchedulerExecutor() {
        schedulerExecutor.shutdownNow();
        try {
            if (!schedulerExecutor.awaitTermination(5, TimeUnit.SECONDS)) {
                log.warn("Scheduler executor did not terminate within timeout");
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    public IPage<SchedulerWorkflow> pageWorkflows(Page<SchedulerWorkflow> page, String keyword, String status) {
        String normalizedKeyword = StringUtils.hasText(keyword) ? keyword.trim() : null;
        return lambdaQuery()
                .eq(SchedulerWorkflow::getTenantId, tenantAccessService.requireCurrentTenantId())
                .and(StringUtils.hasText(normalizedKeyword), wrapper -> wrapper
                        .like(SchedulerWorkflow::getWorkflowName, normalizedKeyword)
                        .or()
                        .like(SchedulerWorkflow::getDescription, normalizedKeyword)
                        .or()
                        .like(SchedulerWorkflow::getPeriod, normalizedKeyword)
                        .or()
                        .like(SchedulerWorkflow::getCron, normalizedKeyword))
                .eq(StringUtils.hasText(status), SchedulerWorkflow::getStatus, status)
                .orderByDesc(SchedulerWorkflow::getId)
                .page(page);
    }

    public List<SchedulerWorkflow> listWorkflows(String keyword, String status) {
        String normalizedKeyword = StringUtils.hasText(keyword) ? keyword.trim() : null;
        return lambdaQuery()
                .eq(SchedulerWorkflow::getTenantId, tenantAccessService.requireCurrentTenantId())
                .and(StringUtils.hasText(normalizedKeyword), wrapper -> wrapper
                        .like(SchedulerWorkflow::getWorkflowName, normalizedKeyword)
                        .or()
                        .like(SchedulerWorkflow::getDescription, normalizedKeyword)
                        .or()
                        .like(SchedulerWorkflow::getPeriod, normalizedKeyword)
                        .or()
                        .like(SchedulerWorkflow::getCron, normalizedKeyword))
                .eq(StringUtils.hasText(status), SchedulerWorkflow::getStatus, status)
                .orderByDesc(SchedulerWorkflow::getId)
                .list();
    }

    public SchedulerWorkflowResponse toWorkflowResponse(SchedulerWorkflow workflow) {
        return SchedulerWorkflowResponse.from(
                workflow,
                countNodes(workflow.getId()),
                latestVersionName(workflow.getId()),
                latestExecutionStatus(workflow.getId())
        );
    }

    @Transactional
    public SchedulerWorkflowResponse createWorkflow(SchedulerWorkflowRequest request) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        validateUniqueName(request.getWorkflowName(), tenantId, null);
        SchedulerWorkflow workflow = new SchedulerWorkflow();
        applyWorkflowRequest(workflow, request);
        workflow.setTenantId(tenantId);
        workflow.setCreatedBy(tenantAccessService.requireCurrentUser().getId());
        save(workflow);
        return toWorkflowResponse(workflow);
    }

    @Transactional
    public SchedulerWorkflowResponse updateWorkflow(Long id, SchedulerWorkflowRequest request) {
        SchedulerWorkflow workflow = getRequired(id);
        validateUniqueName(request.getWorkflowName(), workflow.getTenantId(), id);
        applyWorkflowRequest(workflow, request);
        updateById(workflow);
        return toWorkflowResponse(workflow);
    }

    @Transactional
    public void deleteWorkflow(Long id) {
        SchedulerWorkflow workflow = getRequired(id);
        assertNoRunningExecution(workflow);
        removeById(workflow.getId());
        deleteChildren(workflow.getId());
    }

    public SchedulerWorkflow getRequired(Long id) {
        SchedulerWorkflow workflow = lambdaQuery()
                .eq(SchedulerWorkflow::getId, id)
                .eq(SchedulerWorkflow::getTenantId, tenantAccessService.requireCurrentTenantId())
                .last("LIMIT 1")
                .one();
        if (workflow == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return workflow;
    }

    public SchedulerDefinitionResponse getDefinition(Long workflowId) {
        SchedulerWorkflow workflow = getRequired(workflowId);
        return buildDefinitionResponse(workflow);
    }

    @Transactional
    public SchedulerDefinitionResponse updateDefinition(Long workflowId, SchedulerDefinitionRequest request) {
        SchedulerWorkflow workflow = getRequired(workflowId);
        SchedulerValidationResponse validation = validateDefinition(request);
        if (!Boolean.TRUE.equals(validation.getValid())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), String.join("; ", validation.getErrors()));
        }

        deleteDefinition(workflow.getId());
        Long tenantId = workflow.getTenantId();
        for (SchedulerNodeRequest nodeRequest : safeNodes(request)) {
            FlinkJob job = flinkJobService.getRequired(nodeRequest.getFlinkJobId());
            SchedulerWorkflowNode node = new SchedulerWorkflowNode();
            node.setWorkflowId(workflow.getId());
            node.setNodeKey(nodeRequest.getNodeKey().trim());
            node.setFlinkJobId(job.getId());
            node.setJobName(job.getJobName());
            node.setJobType(job.getJobType());
            node.setMaxRetries(defaultInt(nodeRequest.getMaxRetries(), 0));
            node.setRetryInterval(defaultInt(nodeRequest.getRetryInterval(), 60));
            node.setTimeoutMinutes(defaultInt(nodeRequest.getTimeoutMinutes(), 0));
            node.setOnTimeout(defaultString(nodeRequest.getOnTimeout(), "ALARM_ONLY"));
            node.setPositionX(defaultInt(nodeRequest.getPositionX(), 40));
            node.setPositionY(defaultInt(nodeRequest.getPositionY(), 80));
            node.setTenantId(tenantId);
            nodeMapper.insert(node);
        }
        for (SchedulerEdgeRequest edgeRequest : safeEdges(request)) {
            SchedulerWorkflowEdge edge = new SchedulerWorkflowEdge();
            edge.setWorkflowId(workflow.getId());
            edge.setFromNodeKey(edgeRequest.getFromNodeKey().trim());
            edge.setToNodeKey(edgeRequest.getToNodeKey().trim());
            edge.setStrategy(defaultString(edgeRequest.getStrategy(), "WAIT_SUCCESS"));
            edge.setTenantId(tenantId);
            edgeMapper.insert(edge);
        }
        for (SchedulerVariableRequest variableRequest : safeVariables(request)) {
            SchedulerWorkflowVariable variable = new SchedulerWorkflowVariable();
            variable.setWorkflowId(workflow.getId());
            variable.setVariableKey(variableRequest.getVariableKey().trim());
            variable.setVariableValue(variableRequest.getVariableValue());
            variable.setTenantId(tenantId);
            variableMapper.insert(variable);
        }
        return buildDefinitionResponse(workflow);
    }

    public SchedulerValidationResponse validateCurrentDefinition(Long workflowId) {
        getRequired(workflowId);
        SchedulerDefinitionRequest request = new SchedulerDefinitionRequest();
        request.setNodes(listNodes(workflowId).stream().map(this::toNodeRequest).toList());
        request.setEdges(listEdges(workflowId).stream().map(this::toEdgeRequest).toList());
        request.setVariables(listVariables(workflowId).stream().map(this::toVariableRequest).toList());
        return validateDefinition(request);
    }

    public SchedulerValidationResponse validateDefinition(SchedulerDefinitionRequest request) {
        List<String> errors = new ArrayList<>();
        List<String> warnings = new ArrayList<>();
        List<SchedulerNodeRequest> nodes = safeNodes(request);
        List<SchedulerEdgeRequest> edges = safeEdges(request);
        List<SchedulerVariableRequest> variables = safeVariables(request);

        if (nodes.isEmpty()) {
            warnings.add("当前工作流没有节点，保存草稿可通过，但不能发布或运行");
        }

        Set<String> nodeKeys = new LinkedHashSet<>();
        Set<String> duplicateNodes = new LinkedHashSet<>();
        for (SchedulerNodeRequest node : nodes) {
            String nodeKey = normalize(node.getNodeKey());
            if (!StringUtils.hasText(nodeKey)) {
                errors.add("节点标识不能为空");
                continue;
            }
            if (!nodeKeys.add(nodeKey)) {
                duplicateNodes.add(nodeKey);
            }
            if (node.getFlinkJobId() == null) {
                errors.add("节点 " + nodeKey + " 未绑定 Flink 作业");
            } else {
                try {
                    flinkJobService.getRequired(node.getFlinkJobId());
                } catch (BusinessException e) {
                    errors.add("节点 " + nodeKey + " 绑定的 Flink 作业不存在或无权限访问");
                }
            }
        }
        if (!duplicateNodes.isEmpty()) {
            errors.add("节点标识重复: " + String.join(", ", duplicateNodes));
        }

        Set<String> edgeKeys = new LinkedHashSet<>();
        for (SchedulerEdgeRequest edge : edges) {
            String from = normalize(edge.getFromNodeKey());
            String to = normalize(edge.getToNodeKey());
            if (!nodeKeys.contains(from)) {
                errors.add("依赖边上游节点不存在: " + from);
            }
            if (!nodeKeys.contains(to)) {
                errors.add("依赖边下游节点不存在: " + to);
            }
            if (from.equals(to)) {
                errors.add("节点不能依赖自身: " + from);
            }
            if (!edgeKeys.add(from + "->" + to)) {
                errors.add("依赖边重复: " + from + " -> " + to);
            }
        }
        if (hasCycle(nodeKeys, edges)) {
            errors.add("DAG 存在循环依赖");
        }

        Set<String> variableKeys = new LinkedHashSet<>();
        for (SchedulerVariableRequest variable : variables) {
            String key = normalize(variable.getVariableKey());
            if (StringUtils.hasText(key) && !variableKeys.add(key)) {
                errors.add("变量名重复: " + key);
            }
        }

        return SchedulerValidationResponse.builder()
                .valid(errors.isEmpty())
                .errors(errors)
                .warnings(warnings)
                .build();
    }

    @Transactional
    public SchedulerVersionResponse publishVersion(Long workflowId, String remark) {
        SchedulerWorkflow workflow = getRequired(workflowId);
        SchedulerValidationResponse validation = validateCurrentDefinition(workflowId);
        if (!Boolean.TRUE.equals(validation.getValid()) || countNodes(workflowId) == 0) {
            List<String> errors = new ArrayList<>(validation.getErrors());
            if (countNodes(workflowId) == 0) {
                errors.add("工作流没有节点，不能发布版本");
            }
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), String.join("; ", errors));
        }

        Integer nextVersionNo = nextVersionNo(workflowId);
        SchedulerWorkflowVersion version = new SchedulerWorkflowVersion();
        version.setWorkflowId(workflowId);
        version.setVersionNo(nextVersionNo);
        version.setVersionName("V" + nextVersionNo);
        version.setSnapshotJson(writeSnapshot(buildDefinitionResponse(workflow)));
        version.setRemark(StringUtils.hasText(remark) ? remark.trim() : "发布工作流版本 " + version.getVersionName());
        version.setTenantId(workflow.getTenantId());
        version.setCreatedBy(tenantAccessService.requireCurrentUser().getId());
        versionMapper.insert(version);
        return SchedulerVersionResponse.from(version);
    }

    public List<SchedulerVersionResponse> listVersions(Long workflowId) {
        getRequired(workflowId);
        return versionMapper.selectList(new LambdaQueryWrapper<SchedulerWorkflowVersion>()
                        .eq(SchedulerWorkflowVersion::getWorkflowId, workflowId)
                        .eq(SchedulerWorkflowVersion::getTenantId, tenantAccessService.requireCurrentTenantId())
                        .orderByDesc(SchedulerWorkflowVersion::getVersionNo))
                .stream()
                .map(SchedulerVersionResponse::from)
                .toList();
    }

    public SchedulerExecutionResponse runWorkflow(Long workflowId) {
        SchedulerWorkflow workflow = getRequired(workflowId);
        SchedulerValidationResponse validation = validateCurrentDefinition(workflowId);
        if (!Boolean.TRUE.equals(validation.getValid()) || countNodes(workflowId) == 0) {
            List<String> errors = new ArrayList<>(validation.getErrors());
            if (countNodes(workflowId) == 0) {
                errors.add("工作流没有节点，不能运行");
            }
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), String.join("; ", errors));
        }

        List<SchedulerWorkflowNode> nodes = listNodes(workflowId);
        List<SchedulerWorkflowEdge> edges = listEdges(workflowId);
        assertConcurrentPolicy(workflow);
        SchedulerWorkflowVersion latestVersion = latestVersion(workflowId);
        SchedulerExecution execution = new SchedulerExecution();
        execution.setWorkflowId(workflowId);
        execution.setVersionId(latestVersion == null ? null : latestVersion.getId());
        execution.setTriggerType("MANUAL");
        execution.setStatus("RUNNING");
        execution.setMessage("调度运行实例已创建，开始按 DAG 拓扑执行 Flink 作业");
        execution.setStartedAt(LocalDateTime.now());
        execution.setTenantId(workflow.getTenantId());
        execution.setCreatedBy(tenantAccessService.requireCurrentUser().getId());
        executionMapper.insert(execution);

        Map<String, SchedulerNodeExecution> nodeExecutions = new HashMap<>();
        for (SchedulerWorkflowNode node : nodes) {
            SchedulerNodeExecution nodeExecution = new SchedulerNodeExecution();
            nodeExecution.setExecutionId(execution.getId());
            nodeExecution.setWorkflowId(workflowId);
            nodeExecution.setNodeKey(node.getNodeKey());
            nodeExecution.setFlinkJobId(node.getFlinkJobId());
            nodeExecution.setStatus("PENDING");
            nodeExecution.setRetryIndex(0);
            nodeExecution.setTenantId(workflow.getTenantId());
            nodeExecutionMapper.insert(nodeExecution);
            nodeExecutions.put(node.getNodeKey(), nodeExecution);
        }

        schedulerExecutor.submit(() -> executeWorkflowInBackground(workflow, execution, nodes, edges, nodeExecutions));
        workflow.setLastRunTime(execution.getStartedAt());
        updateById(workflow);
        return SchedulerExecutionResponse.from(execution);
    }

    public SchedulerExecutionResponse cancelExecution(Long executionId) {
        SchedulerExecution execution = getExecutionRequired(executionId);
        if (isTerminalExecutionStatus(execution.getStatus())) {
            return SchedulerExecutionResponse.from(execution);
        }
        execution.setStatus("CANCELED");
        execution.setMessage("用户取消运行");
        execution.setFinishedAt(LocalDateTime.now());
        executionMapper.updateById(execution);

        List<SchedulerNodeExecution> activeNodes = nodeExecutionMapper.selectList(new LambdaQueryWrapper<SchedulerNodeExecution>()
                .eq(SchedulerNodeExecution::getExecutionId, executionId)
                .eq(SchedulerNodeExecution::getTenantId, execution.getTenantId())
                .in(SchedulerNodeExecution::getStatus, "PENDING", "RUNNING", "RETRYING"));
        for (SchedulerNodeExecution nodeExecution : activeNodes) {
            if ("RUNNING".equals(nodeExecution.getStatus()) || "RETRYING".equals(nodeExecution.getStatus())) {
                cancelNodeRuntimeJobQuietly(nodeExecution);
                nodeExecution.setStatus("CANCELED");
                nodeExecution.setMessage("用户取消运行，节点已停止");
            } else {
                nodeExecution.setStatus("SKIPPED");
                nodeExecution.setMessage("用户取消运行，节点未执行");
            }
            nodeExecution.setFinishedAt(LocalDateTime.now());
            nodeExecutionMapper.updateById(nodeExecution);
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

    public List<SchedulerNodeExecution> listNodeExecutions(Long executionId) {
        getExecutionRequired(executionId);
        return nodeExecutionMapper.selectList(new LambdaQueryWrapper<SchedulerNodeExecution>()
                .eq(SchedulerNodeExecution::getExecutionId, executionId)
                .eq(SchedulerNodeExecution::getTenantId, tenantAccessService.requireCurrentTenantId())
                .orderByAsc(SchedulerNodeExecution::getId));
    }

    private void executeWorkflowInBackground(
            SchedulerWorkflow workflow,
            SchedulerExecution execution,
            List<SchedulerWorkflowNode> nodes,
            List<SchedulerWorkflowEdge> edges,
            Map<String, SchedulerNodeExecution> nodeExecutions) {
        try {
            if (isExecutionCanceled(execution.getId())) {
                return;
            }
            ExecutionOutcome outcome = executeDagNodes(workflow, execution, nodes, edges, nodeExecutions);
            if (isExecutionCanceled(execution.getId())) {
                return;
            }
            if (outcome.failedCount() > 0) {
                execution.setStatus("FAILED");
                execution.setMessage("工作流运行结束，失败节点 " + outcome.failedCount() + " 个，跳过节点 " + outcome.skippedCount() + " 个");
            } else {
                execution.setStatus("SUCCESS");
                execution.setMessage(outcome.skippedCount() > 0
                        ? "工作流运行成功，已跳过未满足依赖条件的节点 " + outcome.skippedCount() + " 个"
                        : "工作流运行成功，所有节点已按依赖完成");
            }
        } catch (Exception e) {
            if (isExecutionCanceled(execution.getId())) {
                return;
            }
            markPendingNodesSkipped(nodeExecutions, "工作流失败阻断，节点未执行");
            execution.setStatus("FAILED");
            execution.setMessage("工作流运行失败: " + e.getMessage());
            log.warn("Scheduler workflow execution failed: executionId={}, error={}", execution.getId(), e.getMessage());
        }

        execution.setFinishedAt(LocalDateTime.now());
        executionMapper.updateById(execution);
    }

    private SchedulerDefinitionResponse buildDefinitionResponse(SchedulerWorkflow workflow) {
        return SchedulerDefinitionResponse.builder()
                .workflow(toWorkflowResponse(workflow))
                .nodes(listNodes(workflow.getId()).stream().map(SchedulerNodeResponse::from).toList())
                .edges(listEdges(workflow.getId()).stream().map(SchedulerEdgeResponse::from).toList())
                .variables(listVariables(workflow.getId()).stream().map(SchedulerVariableResponse::from).toList())
                .build();
    }

    private List<SchedulerWorkflowNode> listNodes(Long workflowId) {
        return nodeMapper.selectList(new LambdaQueryWrapper<SchedulerWorkflowNode>()
                .eq(SchedulerWorkflowNode::getWorkflowId, workflowId)
                .eq(SchedulerWorkflowNode::getTenantId, tenantAccessService.requireCurrentTenantId())
                .orderByAsc(SchedulerWorkflowNode::getId));
    }

    private List<SchedulerWorkflowEdge> listEdges(Long workflowId) {
        return edgeMapper.selectList(new LambdaQueryWrapper<SchedulerWorkflowEdge>()
                .eq(SchedulerWorkflowEdge::getWorkflowId, workflowId)
                .eq(SchedulerWorkflowEdge::getTenantId, tenantAccessService.requireCurrentTenantId())
                .orderByAsc(SchedulerWorkflowEdge::getId));
    }

    private List<SchedulerWorkflowVariable> listVariables(Long workflowId) {
        return variableMapper.selectList(new LambdaQueryWrapper<SchedulerWorkflowVariable>()
                .eq(SchedulerWorkflowVariable::getWorkflowId, workflowId)
                .eq(SchedulerWorkflowVariable::getTenantId, tenantAccessService.requireCurrentTenantId())
                .orderByAsc(SchedulerWorkflowVariable::getId));
    }

    private ExecutionOutcome executeDagNodes(
            SchedulerWorkflow workflow,
            SchedulerExecution execution,
            List<SchedulerWorkflowNode> nodes,
            List<SchedulerWorkflowEdge> edges,
            Map<String, SchedulerNodeExecution> nodeExecutions) {
        Map<String, SchedulerWorkflowNode> nodeByKey = new HashMap<>();
        for (SchedulerWorkflowNode node : nodes) {
            nodeByKey.put(node.getNodeKey(), node);
        }
        int successCount = 0;
        int failedCount = 0;
        int skippedCount = 0;
        List<String> executionOrder = "SERIAL_QUEUE".equals(workflow.getExecutionMode())
                ? nodes.stream().map(SchedulerWorkflowNode::getNodeKey).toList()
                : topologicalOrder(nodes, edges);
        for (String nodeKey : executionOrder) {
            assertExecutionNotCanceled(execution.getId());
            SchedulerWorkflowNode node = nodeByKey.get(nodeKey);
            SchedulerNodeExecution nodeExecution = nodeExecutions.get(nodeKey);
            if (node == null || nodeExecution == null) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "调度节点不存在: " + nodeKey);
            }
            if (!"SERIAL_QUEUE".equals(workflow.getExecutionMode()) && !dependenciesSatisfied(nodeKey, edges, nodeExecutions)) {
                markNodeSkipped(nodeExecution, "依赖条件未满足，节点跳过执行");
                skippedCount++;
                continue;
            }
            try {
                executeSingleNode(execution, node, nodeExecution);
                successCount++;
            } catch (RuntimeException e) {
                failedCount++;
                if (!"CONTINUE_NEXT".equals(workflow.getFailureStrategy())) {
                    throw e;
                }
            }
        }
        return new ExecutionOutcome(successCount, failedCount, skippedCount);
    }

    private void assertConcurrentPolicy(SchedulerWorkflow workflow) {
        if (!"SERIAL_RUNS".equals(workflow.getConcurrentPolicy())) {
            return;
        }
        Long runningCount = countRunningExecutions(workflow);
        if (runningCount != null && runningCount > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "工作流已有运行中的实例，当前并发策略禁止重复运行");
        }
    }

    private void assertNoRunningExecution(SchedulerWorkflow workflow) {
        Long runningCount = countRunningExecutions(workflow);
        if (runningCount != null && runningCount > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "工作流正在运行中，不能删除");
        }
    }

    private Long countRunningExecutions(SchedulerWorkflow workflow) {
        Long runningCount = executionMapper.selectCount(new LambdaQueryWrapper<SchedulerExecution>()
                .eq(SchedulerExecution::getWorkflowId, workflow.getId())
                .eq(SchedulerExecution::getTenantId, workflow.getTenantId())
                .eq(SchedulerExecution::getStatus, "RUNNING"));
        return runningCount;
    }

    private boolean dependenciesSatisfied(
            String nodeKey,
            List<SchedulerWorkflowEdge> edges,
            Map<String, SchedulerNodeExecution> nodeExecutions) {
        List<SchedulerWorkflowEdge> inboundEdges = edges.stream()
                .filter(edge -> nodeKey.equals(edge.getToNodeKey()))
                .toList();
        if (inboundEdges.isEmpty()) {
            return true;
        }
        for (SchedulerWorkflowEdge edge : inboundEdges) {
            SchedulerNodeExecution upstreamExecution = nodeExecutions.get(edge.getFromNodeKey());
            if (upstreamExecution == null || !edgeConditionSatisfied(edge, upstreamExecution.getStatus())) {
                return false;
            }
        }
        return true;
    }

    private static boolean edgeConditionSatisfied(SchedulerWorkflowEdge edge, String upstreamStatus) {
        String strategy = defaultString(edge.getStrategy(), "WAIT_SUCCESS");
        if ("WAIT_FAILED".equals(strategy)) {
            return "FAILED".equals(upstreamStatus);
        }
        if ("WAIT_ENDED".equals(strategy)) {
            return "SUCCESS".equals(upstreamStatus) || "FAILED".equals(upstreamStatus);
        }
        return "SUCCESS".equals(upstreamStatus);
    }

    private void markPendingNodesSkipped(Map<String, SchedulerNodeExecution> nodeExecutions, String message) {
        for (SchedulerNodeExecution nodeExecution : nodeExecutions.values()) {
            if ("PENDING".equals(nodeExecution.getStatus())) {
                markNodeSkipped(nodeExecution, message);
            }
        }
    }

    private void markNodeSkipped(SchedulerNodeExecution nodeExecution, String message) {
        nodeExecution.setStatus("SKIPPED");
        nodeExecution.setMessage(message);
        nodeExecution.setFinishedAt(LocalDateTime.now());
        nodeExecutionMapper.updateById(nodeExecution);
    }

    private void executeSingleNode(
            SchedulerExecution execution,
            SchedulerWorkflowNode node,
            SchedulerNodeExecution nodeExecution) {
        int maxRetries = Math.max(defaultInt(node.getMaxRetries(), 0), 0);
        RuntimeException lastError = null;
        for (int attempt = 0; attempt <= maxRetries; attempt++) {
            assertExecutionNotCanceled(execution.getId());
            nodeExecution.setRetryIndex(attempt);
            nodeExecution.setStatus("RUNNING");
            nodeExecution.setMessage(attempt == 0 ? "开始提交 Flink 作业" : "开始第 " + attempt + " 次重试提交 Flink 作业");
            nodeExecution.setStartedAt(LocalDateTime.now());
            nodeExecutionMapper.updateById(nodeExecution);

            try {
                FlinkJob runtimeJob = flinkJobService.startJobForTenant(node.getFlinkJobId(), execution.getTenantId());
                nodeExecution.setFlinkRuntimeJobId(runtimeJob.getFlinkJobId());
                nodeExecution.setMessage("Flink 作业已提交，等待运行终态: " + runtimeJob.getFlinkJobId());
                nodeExecutionMapper.updateById(nodeExecution);

                FlinkJob finishedJob = waitForTerminalJobStatus(runtimeJob, node, execution.getId(), execution.getTenantId(), nodeExecution);
                if ("FINISHED".equals(finishedJob.getStatus())) {
                    nodeExecution.setStatus("SUCCESS");
                    nodeExecution.setMessage("Flink 作业运行完成: " + finishedJob.getFlinkJobId());
                    nodeExecution.setFinishedAt(LocalDateTime.now());
                    nodeExecutionMapper.updateById(nodeExecution);
                    return;
                }
                lastError = new BusinessException(
                        ResultCode.BAD_REQUEST.getCode(),
                        "节点 " + node.getJobName() + " 运行失败，Flink 状态: " + finishedJob.getStatus());
            } catch (RuntimeException e) {
                lastError = e;
            }

            if (isExecutionCanceled(execution.getId())) {
                nodeExecution.setStatus("CANCELED");
                nodeExecution.setMessage("用户取消运行，节点已停止");
                nodeExecution.setFinishedAt(LocalDateTime.now());
                nodeExecutionMapper.updateById(nodeExecution);
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "工作流运行已取消");
            }

            nodeExecution.setStatus(attempt < maxRetries ? "RETRYING" : "FAILED");
            nodeExecution.setMessage(lastError == null ? "节点运行失败" : lastError.getMessage());
            nodeExecution.setFinishedAt(LocalDateTime.now());
            nodeExecutionMapper.updateById(nodeExecution);

            if (attempt < maxRetries) {
                sleepQuietly(Math.max(defaultInt(node.getRetryInterval(), 60), 0) * 1000L);
            }
        }

        throw new BusinessException(
                ResultCode.BAD_REQUEST.getCode(),
                lastError == null ? "节点 " + node.getJobName() + " 运行失败" : lastError.getMessage());
    }

    private FlinkJob waitForTerminalJobStatus(
            FlinkJob job,
            SchedulerWorkflowNode node,
            Long executionId,
            Long tenantId,
            SchedulerNodeExecution nodeExecution) {
        int timeoutMinutes = defaultInt(node.getTimeoutMinutes(), 0);
        LocalDateTime deadline = LocalDateTime.now().plusMinutes(timeoutMinutes > 0 ? timeoutMinutes : 30);
        FlinkJob current = job;
        while (LocalDateTime.now().isBefore(deadline)) {
            if (isExecutionCanceled(executionId)) {
                cancelNodeRuntimeJobQuietly(nodeExecution);
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "工作流运行已取消");
            }
            current = flinkJobService.syncJobStatusForTenant(current, tenantId);
            if (isTerminalFlinkStatus(current.getStatus())) {
                return current;
            }
            sleepQuietly(2000L);
        }
        throw new BusinessException(
                ResultCode.BAD_REQUEST.getCode(),
                "节点 " + node.getJobName() + " 运行超时，超过 " + (timeoutMinutes > 0 ? timeoutMinutes : 30) + " 分钟未完成");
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

    private void assertExecutionNotCanceled(Long executionId) {
        if (isExecutionCanceled(executionId)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "工作流运行已取消");
        }
    }

    private boolean isExecutionCanceled(Long executionId) {
        SchedulerExecution execution = executionMapper.selectById(executionId);
        return execution != null && "CANCELED".equals(execution.getStatus());
    }

    private void cancelNodeRuntimeJobQuietly(SchedulerNodeExecution nodeExecution) {
        try {
            flinkJobService.cancelJobForTenant(nodeExecution.getFlinkJobId(), nodeExecution.getTenantId());
        } catch (Exception e) {
            log.warn("Failed to cancel scheduler node runtime job: nodeExecutionId={}, error={}",
                    nodeExecution.getId(), e.getMessage());
        }
    }

    private List<String> topologicalOrder(List<SchedulerWorkflowNode> nodes, List<SchedulerWorkflowEdge> edges) {
        Map<String, List<String>> graph = new HashMap<>();
        Map<String, Integer> indegree = new HashMap<>();
        for (SchedulerWorkflowNode node : nodes) {
            graph.put(node.getNodeKey(), new ArrayList<>());
            indegree.put(node.getNodeKey(), 0);
        }
        for (SchedulerWorkflowEdge edge : edges) {
            if (!graph.containsKey(edge.getFromNodeKey()) || !indegree.containsKey(edge.getToNodeKey())) {
                continue;
            }
            graph.get(edge.getFromNodeKey()).add(edge.getToNodeKey());
            indegree.put(edge.getToNodeKey(), indegree.get(edge.getToNodeKey()) + 1);
        }
        ArrayDeque<String> queue = new ArrayDeque<>();
        indegree.forEach((nodeKey, degree) -> {
            if (degree == 0) {
                queue.add(nodeKey);
            }
        });

        List<String> order = new ArrayList<>();
        while (!queue.isEmpty()) {
            String current = queue.removeFirst();
            order.add(current);
            for (String next : graph.getOrDefault(current, List.of())) {
                int degree = indegree.get(next) - 1;
                indegree.put(next, degree);
                if (degree == 0) {
                    queue.add(next);
                }
            }
        }
        if (order.size() != nodes.size()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "DAG 存在循环依赖，不能运行");
        }
        return order;
    }

    private static boolean isTerminalFlinkStatus(String status) {
        return "FINISHED".equals(status)
                || "FAILED".equals(status)
                || "CANCELED".equals(status)
                || "SUSPENDED".equals(status);
    }

    private static boolean isTerminalExecutionStatus(String status) {
        return "SUCCESS".equals(status)
                || "FAILED".equals(status)
                || "CANCELED".equals(status);
    }

    private static void sleepQuietly(long millis) {
        try {
            Thread.sleep(millis);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "调度运行被中断");
        }
    }

    private void applyWorkflowRequest(SchedulerWorkflow workflow, SchedulerWorkflowRequest request) {
        workflow.setWorkflowName(request.getWorkflowName().trim());
        workflow.setDescription(request.getDescription());
        workflow.setCron(trimToNull(request.getCron()));
        workflow.setPeriod(trimToNull(request.getPeriod()));
        workflow.setTimezone(defaultString(request.getTimezone(), "Asia/Shanghai"));
        workflow.setStatus(defaultString(request.getStatus(), "PAUSED"));
        workflow.setExecutionMode(defaultString(request.getExecutionMode(), "TOPOLOGY"));
        workflow.setFailureStrategy(defaultString(request.getFailureStrategy(), "BLOCK_ALL"));
        workflow.setConcurrentPolicy(defaultString(request.getConcurrentPolicy(), "SERIAL_RUNS"));
        workflow.setAlertChannelId(request.getAlertChannelId());
    }

    private void validateUniqueName(String name, Long tenantId, Long currentId) {
        long count = lambdaQuery()
                .eq(SchedulerWorkflow::getTenantId, tenantId)
                .eq(SchedulerWorkflow::getWorkflowName, name.trim())
                .ne(currentId != null, SchedulerWorkflow::getId, currentId)
                .count();
        if (count > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "工作流名称已存在");
        }
    }

    private void deleteDefinition(Long workflowId) {
        nodeMapper.delete(new LambdaQueryWrapper<SchedulerWorkflowNode>().eq(SchedulerWorkflowNode::getWorkflowId, workflowId));
        edgeMapper.delete(new LambdaQueryWrapper<SchedulerWorkflowEdge>().eq(SchedulerWorkflowEdge::getWorkflowId, workflowId));
        variableMapper.delete(new LambdaQueryWrapper<SchedulerWorkflowVariable>().eq(SchedulerWorkflowVariable::getWorkflowId, workflowId));
    }

    private void deleteChildren(Long workflowId) {
        deleteDefinition(workflowId);
        versionMapper.delete(new LambdaQueryWrapper<SchedulerWorkflowVersion>().eq(SchedulerWorkflowVersion::getWorkflowId, workflowId));
        nodeExecutionMapper.delete(new LambdaQueryWrapper<SchedulerNodeExecution>().eq(SchedulerNodeExecution::getWorkflowId, workflowId));
        executionMapper.delete(new LambdaQueryWrapper<SchedulerExecution>().eq(SchedulerExecution::getWorkflowId, workflowId));
    }

    private int countNodes(Long workflowId) {
        return Math.toIntExact(nodeMapper.selectCount(new LambdaQueryWrapper<SchedulerWorkflowNode>().eq(SchedulerWorkflowNode::getWorkflowId, workflowId)));
    }

    private String latestVersionName(Long workflowId) {
        SchedulerWorkflowVersion version = latestVersion(workflowId);
        return version == null ? null : version.getVersionName();
    }

    private SchedulerWorkflowVersion latestVersion(Long workflowId) {
        return versionMapper.selectOne(new LambdaQueryWrapper<SchedulerWorkflowVersion>()
                .eq(SchedulerWorkflowVersion::getWorkflowId, workflowId)
                .orderByDesc(SchedulerWorkflowVersion::getVersionNo)
                .last("LIMIT 1"));
    }

    private String latestExecutionStatus(Long workflowId) {
        SchedulerExecution execution = executionMapper.selectOne(new LambdaQueryWrapper<SchedulerExecution>()
                .eq(SchedulerExecution::getWorkflowId, workflowId)
                .orderByDesc(SchedulerExecution::getId)
                .last("LIMIT 1"));
        return execution == null ? null : execution.getStatus();
    }

    private Integer nextVersionNo(Long workflowId) {
        SchedulerWorkflowVersion version = latestVersion(workflowId);
        return version == null ? 1 : version.getVersionNo() + 1;
    }

    private String writeSnapshot(SchedulerDefinitionResponse definition) {
        try {
            return objectMapper.writeValueAsString(definition);
        } catch (JsonProcessingException e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "工作流版本快照序列化失败");
        }
    }

    private SchedulerNodeRequest toNodeRequest(SchedulerWorkflowNode node) {
        SchedulerNodeRequest request = new SchedulerNodeRequest();
        request.setNodeKey(node.getNodeKey());
        request.setFlinkJobId(node.getFlinkJobId());
        request.setMaxRetries(node.getMaxRetries());
        request.setRetryInterval(node.getRetryInterval());
        request.setTimeoutMinutes(node.getTimeoutMinutes());
        request.setOnTimeout(node.getOnTimeout());
        request.setPositionX(node.getPositionX());
        request.setPositionY(node.getPositionY());
        return request;
    }

    private SchedulerEdgeRequest toEdgeRequest(SchedulerWorkflowEdge edge) {
        SchedulerEdgeRequest request = new SchedulerEdgeRequest();
        request.setFromNodeKey(edge.getFromNodeKey());
        request.setToNodeKey(edge.getToNodeKey());
        request.setStrategy(edge.getStrategy());
        return request;
    }

    private SchedulerVariableRequest toVariableRequest(SchedulerWorkflowVariable variable) {
        SchedulerVariableRequest request = new SchedulerVariableRequest();
        request.setVariableKey(variable.getVariableKey());
        request.setVariableValue(variable.getVariableValue());
        return request;
    }

    private boolean hasCycle(Set<String> nodeKeys, List<SchedulerEdgeRequest> edges) {
        Map<String, List<String>> graph = new HashMap<>();
        Map<String, Integer> indegree = new HashMap<>();
        for (String nodeKey : nodeKeys) {
            graph.put(nodeKey, new ArrayList<>());
            indegree.put(nodeKey, 0);
        }
        for (SchedulerEdgeRequest edge : edges) {
            String from = normalize(edge.getFromNodeKey());
            String to = normalize(edge.getToNodeKey());
            if (!nodeKeys.contains(from) || !nodeKeys.contains(to)) {
                continue;
            }
            graph.get(from).add(to);
            indegree.put(to, indegree.get(to) + 1);
        }
        ArrayDeque<String> queue = new ArrayDeque<>();
        indegree.forEach((nodeKey, degree) -> {
            if (degree == 0) {
                queue.add(nodeKey);
            }
        });
        Set<String> visited = new HashSet<>();
        while (!queue.isEmpty()) {
            String current = queue.removeFirst();
            visited.add(current);
            for (String next : graph.getOrDefault(current, List.of())) {
                int nextDegree = indegree.get(next) - 1;
                indegree.put(next, nextDegree);
                if (nextDegree == 0) {
                    queue.add(next);
                }
            }
        }
        return visited.size() != nodeKeys.size();
    }

    private static List<SchedulerNodeRequest> safeNodes(SchedulerDefinitionRequest request) {
        return request == null || request.getNodes() == null ? List.of() : request.getNodes();
    }

    private record ExecutionOutcome(int successCount, int failedCount, int skippedCount) {
    }

    private static List<SchedulerEdgeRequest> safeEdges(SchedulerDefinitionRequest request) {
        return request == null || request.getEdges() == null ? List.of() : request.getEdges();
    }

    private static List<SchedulerVariableRequest> safeVariables(SchedulerDefinitionRequest request) {
        return request == null || request.getVariables() == null ? List.of() : request.getVariables();
    }

    private static String normalize(String value) {
        return value == null ? "" : value.trim();
    }

    private static String trimToNull(String value) {
        return StringUtils.hasText(value) ? value.trim() : null;
    }

    private static String defaultString(String value, String fallback) {
        return StringUtils.hasText(value) ? value.trim() : fallback;
    }

    private static Integer defaultInt(Integer value, Integer fallback) {
        return value == null ? fallback : value;
    }
}
