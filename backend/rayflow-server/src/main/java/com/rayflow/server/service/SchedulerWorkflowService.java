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
import lombok.RequiredArgsConstructor;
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

    @Transactional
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

        SchedulerWorkflowVersion latestVersion = latestVersion(workflowId);
        SchedulerExecution execution = new SchedulerExecution();
        execution.setWorkflowId(workflowId);
        execution.setVersionId(latestVersion == null ? null : latestVersion.getId());
        execution.setTriggerType("MANUAL");
        execution.setStatus("CREATED");
        execution.setMessage("运行实例已创建，执行引擎待接入");
        execution.setTenantId(workflow.getTenantId());
        execution.setCreatedBy(tenantAccessService.requireCurrentUser().getId());
        executionMapper.insert(execution);

        for (SchedulerWorkflowNode node : listNodes(workflowId)) {
            SchedulerNodeExecution nodeExecution = new SchedulerNodeExecution();
            nodeExecution.setExecutionId(execution.getId());
            nodeExecution.setWorkflowId(workflowId);
            nodeExecution.setNodeKey(node.getNodeKey());
            nodeExecution.setFlinkJobId(node.getFlinkJobId());
            nodeExecution.setStatus("PENDING");
            nodeExecution.setRetryIndex(0);
            nodeExecution.setTenantId(workflow.getTenantId());
            nodeExecutionMapper.insert(nodeExecution);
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
        executionMapper.delete(new LambdaQueryWrapper<SchedulerExecution>().eq(SchedulerExecution::getWorkflowId, workflowId));
        nodeExecutionMapper.delete(new LambdaQueryWrapper<SchedulerNodeExecution>().eq(SchedulerNodeExecution::getWorkflowId, workflowId));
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
