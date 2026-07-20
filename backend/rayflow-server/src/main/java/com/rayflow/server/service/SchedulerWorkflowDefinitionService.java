package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.SchedulerWorkflowEdgeMapper;
import com.rayflow.server.mapper.SchedulerWorkflowNodeMapper;
import com.rayflow.server.mapper.SchedulerWorkflowVariableMapper;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.SchedulerWorkflow;
import com.rayflow.server.model.entity.SchedulerWorkflowEdge;
import com.rayflow.server.model.entity.SchedulerWorkflowNode;
import com.rayflow.server.model.entity.SchedulerWorkflowVariable;
import com.rayflow.server.model.request.scheduler.SchedulerDefinitionRequest;
import com.rayflow.server.model.request.scheduler.SchedulerEdgeRequest;
import com.rayflow.server.model.request.scheduler.SchedulerNodeRequest;
import com.rayflow.server.model.request.scheduler.SchedulerVariableRequest;
import com.rayflow.server.model.response.scheduler.SchedulerDefinitionResponse;
import com.rayflow.server.model.response.scheduler.SchedulerEdgeResponse;
import com.rayflow.server.model.response.scheduler.SchedulerNodeResponse;
import com.rayflow.server.model.response.scheduler.SchedulerValidationResponse;
import com.rayflow.server.model.response.scheduler.SchedulerVariableResponse;
import com.rayflow.server.model.response.scheduler.SchedulerWorkflowResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.List;

import static com.rayflow.server.model.enums.SchedulerConstants.EDGE_STRATEGY_WAIT_SUCCESS;
import static com.rayflow.server.model.enums.SchedulerConstants.NODE_EXECUTION_ENABLED_DEFAULT;
import static com.rayflow.server.model.enums.SchedulerConstants.TIMEOUT_POLICY_ALARM_ONLY;

@Service
@RequiredArgsConstructor
public class SchedulerWorkflowDefinitionService {

    private final TenantAccessService tenantAccessService;
    private final FlinkJobService flinkJobService;
    private final SchedulerWorkflowNodeMapper nodeMapper;
    private final SchedulerWorkflowEdgeMapper edgeMapper;
    private final SchedulerWorkflowVariableMapper variableMapper;
    private final SchedulerDefinitionValidator definitionValidator;

    public SchedulerDefinitionResponse buildDefinitionResponse(
            SchedulerWorkflow workflow,
            SchedulerWorkflowResponse workflowResponse) {
        return SchedulerDefinitionResponse.builder()
                .workflow(workflowResponse)
                .nodes(listNodes(workflow.getId()).stream().map(SchedulerNodeResponse::from).toList())
                .edges(listEdges(workflow.getId()).stream().map(SchedulerEdgeResponse::from).toList())
                .variables(listVariables(workflow.getId()).stream().map(SchedulerVariableResponse::from).toList())
                .build();
    }

    public SchedulerDefinitionResponse updateDefinition(
            SchedulerWorkflow workflow,
            SchedulerWorkflowResponse workflowResponse,
            SchedulerDefinitionRequest request) {
        SchedulerValidationResponse validation = validateDefinition(request);
        if (!Boolean.TRUE.equals(validation.getValid())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), String.join("; ", validation.getErrors()));
        }

        deleteDefinition(workflow);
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
            node.setOnTimeout(defaultString(nodeRequest.getOnTimeout(), TIMEOUT_POLICY_ALARM_ONLY));
            node.setExecutionEnabled(defaultBoolean(nodeRequest.getExecutionEnabled(), NODE_EXECUTION_ENABLED_DEFAULT));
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
            edge.setStrategy(defaultString(edgeRequest.getStrategy(), EDGE_STRATEGY_WAIT_SUCCESS));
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
        return buildDefinitionResponse(workflow, workflowResponse);
    }

    public SchedulerValidationResponse validateCurrentDefinition(Long workflowId) {
        SchedulerDefinitionRequest request = new SchedulerDefinitionRequest();
        request.setNodes(listNodes(workflowId).stream().map(this::toNodeRequest).toList());
        request.setEdges(listEdges(workflowId).stream().map(this::toEdgeRequest).toList());
        request.setVariables(listVariables(workflowId).stream().map(this::toVariableRequest).toList());
        return validateDefinition(request);
    }

    public SchedulerValidationResponse validateCurrentDefinition(Long workflowId, Long tenantId) {
        SchedulerDefinitionRequest request = new SchedulerDefinitionRequest();
        request.setNodes(listNodes(workflowId, tenantId).stream().map(this::toNodeRequest).toList());
        request.setEdges(listEdges(workflowId, tenantId).stream().map(this::toEdgeRequest).toList());
        request.setVariables(listVariables(workflowId, tenantId).stream().map(this::toVariableRequest).toList());
        return validateDefinition(request, tenantId);
    }

    public SchedulerValidationResponse validateDefinition(SchedulerDefinitionRequest request) {
        return definitionValidator.validate(request);
    }

    public SchedulerValidationResponse validateDefinition(SchedulerDefinitionRequest request, Long tenantId) {
        return definitionValidator.validate(request, tenantId);
    }

    public void deleteDefinition(SchedulerWorkflow workflow) {
        nodeMapper.delete(new LambdaQueryWrapper<SchedulerWorkflowNode>()
                .eq(SchedulerWorkflowNode::getWorkflowId, workflow.getId())
                .eq(SchedulerWorkflowNode::getTenantId, workflow.getTenantId()));
        edgeMapper.delete(new LambdaQueryWrapper<SchedulerWorkflowEdge>()
                .eq(SchedulerWorkflowEdge::getWorkflowId, workflow.getId())
                .eq(SchedulerWorkflowEdge::getTenantId, workflow.getTenantId()));
        variableMapper.delete(new LambdaQueryWrapper<SchedulerWorkflowVariable>()
                .eq(SchedulerWorkflowVariable::getWorkflowId, workflow.getId())
                .eq(SchedulerWorkflowVariable::getTenantId, workflow.getTenantId()));
    }

    public int countNodes(Long workflowId) {
        return Math.toIntExact(nodeMapper.selectCount(new LambdaQueryWrapper<SchedulerWorkflowNode>()
                .eq(SchedulerWorkflowNode::getWorkflowId, workflowId)
                .eq(SchedulerWorkflowNode::getTenantId, tenantAccessService.requireCurrentTenantId())));
    }

    private List<SchedulerWorkflowNode> listNodes(Long workflowId) {
        return listNodes(workflowId, tenantAccessService.requireCurrentTenantId());
    }

    private List<SchedulerWorkflowNode> listNodes(Long workflowId, Long tenantId) {
        return nodeMapper.selectList(new LambdaQueryWrapper<SchedulerWorkflowNode>()
                .eq(SchedulerWorkflowNode::getWorkflowId, workflowId)
                .eq(SchedulerWorkflowNode::getTenantId, tenantId)
                .orderByAsc(SchedulerWorkflowNode::getId));
    }

    private List<SchedulerWorkflowEdge> listEdges(Long workflowId) {
        return listEdges(workflowId, tenantAccessService.requireCurrentTenantId());
    }

    private List<SchedulerWorkflowEdge> listEdges(Long workflowId, Long tenantId) {
        return edgeMapper.selectList(new LambdaQueryWrapper<SchedulerWorkflowEdge>()
                .eq(SchedulerWorkflowEdge::getWorkflowId, workflowId)
                .eq(SchedulerWorkflowEdge::getTenantId, tenantId)
                .orderByAsc(SchedulerWorkflowEdge::getId));
    }

    private List<SchedulerWorkflowVariable> listVariables(Long workflowId) {
        return listVariables(workflowId, tenantAccessService.requireCurrentTenantId());
    }

    private List<SchedulerWorkflowVariable> listVariables(Long workflowId, Long tenantId) {
        return variableMapper.selectList(new LambdaQueryWrapper<SchedulerWorkflowVariable>()
                .eq(SchedulerWorkflowVariable::getWorkflowId, workflowId)
                .eq(SchedulerWorkflowVariable::getTenantId, tenantId)
                .orderByAsc(SchedulerWorkflowVariable::getId));
    }

    private SchedulerNodeRequest toNodeRequest(SchedulerWorkflowNode node) {
        SchedulerNodeRequest request = new SchedulerNodeRequest();
        request.setNodeKey(node.getNodeKey());
        request.setFlinkJobId(node.getFlinkJobId());
        request.setMaxRetries(node.getMaxRetries());
        request.setRetryInterval(node.getRetryInterval());
        request.setTimeoutMinutes(node.getTimeoutMinutes());
        request.setOnTimeout(node.getOnTimeout());
        request.setExecutionEnabled(defaultBoolean(node.getExecutionEnabled(), NODE_EXECUTION_ENABLED_DEFAULT));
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

    private static List<SchedulerNodeRequest> safeNodes(SchedulerDefinitionRequest request) {
        return request == null || request.getNodes() == null ? List.of() : request.getNodes();
    }

    private static List<SchedulerEdgeRequest> safeEdges(SchedulerDefinitionRequest request) {
        return request == null || request.getEdges() == null ? List.of() : request.getEdges();
    }

    private static List<SchedulerVariableRequest> safeVariables(SchedulerDefinitionRequest request) {
        return request == null || request.getVariables() == null ? List.of() : request.getVariables();
    }

    private static String defaultString(String value, String fallback) {
        return org.springframework.util.StringUtils.hasText(value) ? value.trim() : fallback;
    }

    private static Integer defaultInt(Integer value, Integer fallback) {
        return value == null ? fallback : value;
    }

    private static Boolean defaultBoolean(Boolean value, Boolean fallback) {
        return value == null ? fallback : value;
    }
}
