package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.mapper.JobVersionMapper;
import com.rayflow.server.mapper.FlinkClusterMapper;
import com.rayflow.server.mapper.StarRocksConnectionMapper;
import com.rayflow.server.mapper.DataSourceConnectionMapper;
import com.rayflow.server.model.entity.DataSourceConnection;
import com.rayflow.server.mapper.SchedulerWorkflowEdgeMapper;
import com.rayflow.server.mapper.SchedulerWorkflowNodeMapper;
import com.rayflow.server.mapper.SchedulerWorkflowVariableMapper;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobVersion;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.StarRocksConnection;
import com.rayflow.server.model.entity.SchedulerWorkflow;
import com.rayflow.server.model.entity.SchedulerWorkflowEdge;
import com.rayflow.server.model.entity.SchedulerWorkflowNode;
import com.rayflow.server.model.entity.SchedulerWorkflowVariable;
import com.rayflow.server.model.enums.PublishStatus;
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
import org.springframework.beans.BeanUtils;

import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;
import java.util.stream.Collectors;

import static com.rayflow.server.model.enums.SchedulerConstants.EDGE_STRATEGY_WAIT_SUCCESS;
import static com.rayflow.server.model.enums.SchedulerConstants.NODE_EXECUTION_ENABLED_DEFAULT;
import static com.rayflow.server.model.enums.SchedulerConstants.NODE_TYPE_FLINK;
import static com.rayflow.server.model.enums.SchedulerConstants.NODE_TYPE_SHELL;
import static com.rayflow.server.model.enums.SchedulerConstants.TIMEOUT_POLICY_ALARM_ONLY;

@Service
@RequiredArgsConstructor
public class SchedulerWorkflowDefinitionService {

    private final TenantAccessService tenantAccessService;
    private final JobService jobService;
    private final JobMapper jobMapper;
    private final JobVersionMapper jobVersionMapper;
    private final FlinkClusterMapper flinkClusterMapper;
    private final StarRocksConnectionMapper starRocksConnectionMapper;
    @jakarta.annotation.Resource
    private DataSourceConnectionMapper dataSourceConnectionMapper;
    private final JobVersionService jobVersionService;
    private final ServerConnectionService serverConnectionService;
    private final SchedulerWorkflowNodeMapper nodeMapper;
    private final SchedulerWorkflowEdgeMapper edgeMapper;
    private final SchedulerWorkflowVariableMapper variableMapper;
    private final SchedulerDefinitionValidator definitionValidator;

    public void copyDefinition(SchedulerWorkflow source, SchedulerWorkflow target) {
        if (!Objects.equals(source.getTenantId(), target.getTenantId())) {
            throw new BusinessException(ResultCode.FORBIDDEN.getCode(), "只能在当前工作空间内复制工作流");
        }
        String[] excluded = {"id", "workflowId", "tenantId", "createdAt", "updatedAt", "deleted"};
        for (var sourceNode : listNodes(source.getId(), source.getTenantId())) {
            var node = new SchedulerWorkflowNode();
            BeanUtils.copyProperties(sourceNode, node, excluded);
            if (NODE_TYPE_SHELL.equals(sourceNode.getNodeType())) {
                node.setServerConnectionId(null);
                node.setShellScript(null);
                node.setShellWorkingDirectory(null);
            }
            node.setWorkflowId(target.getId());
            node.setTenantId(target.getTenantId());
            nodeMapper.insert(node);
        }
        for (var sourceEdge : listEdges(source.getId(), source.getTenantId())) {
            var edge = new SchedulerWorkflowEdge();
            BeanUtils.copyProperties(sourceEdge, edge, excluded);
            edge.setWorkflowId(target.getId());
            edge.setTenantId(target.getTenantId());
            edgeMapper.insert(edge);
        }
        for (var sourceVariable : listVariables(source.getId(), source.getTenantId())) {
            var variable = new SchedulerWorkflowVariable();
            BeanUtils.copyProperties(sourceVariable, variable, excluded);
            variable.setWorkflowId(target.getId());
            variable.setTenantId(target.getTenantId());
            variableMapper.insert(variable);
        }
    }

    public SchedulerDefinitionResponse buildDefinitionResponse(
            SchedulerWorkflow workflow,
            SchedulerWorkflowResponse workflowResponse) {
        return SchedulerDefinitionResponse.builder()
                .workflow(workflowResponse)
                .nodes(toNodeResponses(listNodes(workflow.getId()), workflow.getTenantId()))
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
            SchedulerWorkflowNode node = new SchedulerWorkflowNode();
            node.setWorkflowId(workflow.getId());
            node.setNodeKey(nodeRequest.getNodeKey().trim());
            node.setNodeType(defaultString(nodeRequest.getNodeType(), NODE_TYPE_FLINK));
            if (com.rayflow.server.model.enums.SchedulerConstants.NODE_TYPE_STARROCKS_SQL.equals(node.getNodeType())) {
                Job job = jobService.getRequired(nodeRequest.getJobId());
                if (!"STARROCKS_SQL".equalsIgnoreCase(job.getJobType())) {
                    throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "StarRocks SQL 节点只能绑定 数据库 SQL 作业");
                }
                node.setJobId(job.getId());
                node.setJobName(job.getJobName());
                node.setJobType("STARROCKS_SQL");
            } else if (NODE_TYPE_SHELL.equals(node.getNodeType())) {
                Job job = jobService.getRequired(nodeRequest.getJobId());
                if (!NODE_TYPE_SHELL.equalsIgnoreCase(job.getJobType())) {
                    throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Shell 节点只能绑定 Shell 作业");
                }
                JobVersion version = jobVersionService.latestVersionRequired(job.getId(), tenantId);
                Job snapshot = jobVersionService.readSnapshot(version, job);
                serverConnectionService.getRequiredForTenant(snapshot.getServerConnectionId(), tenantId);
                node.setJobId(job.getId());
                node.setJobName(job.getJobName());
                node.setJobType(NODE_TYPE_SHELL);
            } else {
                Job job = jobService.getRequired(nodeRequest.getJobId());
                if (NODE_TYPE_SHELL.equalsIgnoreCase(job.getJobType())) {
                    throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink 节点不能绑定 Shell 作业");
                }
                node.setJobId(job.getId());
                node.setJobName(job.getJobName());
                node.setJobType(job.getJobType());
            }
            node.setMaxRetries(defaultInt(nodeRequest.getMaxRetries(), 0));
            node.setRetryInterval(defaultInt(nodeRequest.getRetryInterval(), 60));
            node.setStartDelaySeconds(defaultInt(nodeRequest.getStartDelaySeconds(), 0));
            node.setDownstreamDelaySeconds(defaultInt(nodeRequest.getDownstreamDelaySeconds(), 0));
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

    public SchedulerDefinitionRequest toDefinitionRequest(SchedulerDefinitionResponse snapshot) {
        SchedulerDefinitionRequest request = new SchedulerDefinitionRequest();
        request.setNodes(snapshot == null || snapshot.getNodes() == null
                ? List.of() : snapshot.getNodes().stream().map(this::toNodeRequest).toList());
        request.setEdges(snapshot == null || snapshot.getEdges() == null
                ? List.of() : snapshot.getEdges().stream().map(this::toEdgeRequest).toList());
        request.setVariables(snapshot == null || snapshot.getVariables() == null
                ? List.of() : snapshot.getVariables().stream().map(this::toVariableRequest).toList());
        return request;
    }

    public void assertRunnablePublishedJobs(List<SchedulerWorkflowNode> nodes, Long tenantId) {
        assertPublishedJobs(nodes, tenantId, "运行工作流");
    }

    public void assertPublishableCurrentDefinition(Long workflowId, Long tenantId) {
        assertPublishedJobs(listNodes(workflowId, tenantId), tenantId, "发布工作流");
    }

    private void assertPublishedJobs(List<SchedulerWorkflowNode> nodes, Long tenantId, String action) {
        List<SchedulerWorkflowNode> safeNodes = safeNodeEntities(nodes);
        Map<Long, NodeJobSummary> summaries = loadNodeJobSummaries(safeNodes, tenantId);
        List<String> errors = safeNodes.stream()
                .filter(node -> defaultBoolean(node.getExecutionEnabled(), NODE_EXECUTION_ENABLED_DEFAULT))
                .map(node -> publishedJobError(node, summaries.get(node.getJobId()), action))
                .filter(Objects::nonNull)
                .toList();
        if (!errors.isEmpty()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), String.join("; ", errors));
        }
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

    private List<SchedulerNodeResponse> toNodeResponses(List<SchedulerWorkflowNode> nodes, Long tenantId) {
        Map<Long, NodeJobSummary> summaries = loadNodeJobSummaries(nodes, tenantId);
        return nodes.stream().map(node -> {
            SchedulerNodeResponse response = SchedulerNodeResponse.from(node);
            if (NODE_TYPE_SHELL.equals(node.getNodeType()) && node.getServerConnectionId() != null) {
                try {
                    response.setServerConnectionName(serverConnectionService
                            .getRequiredForTenant(node.getServerConnectionId(), tenantId).getConnectionName());
                } catch (BusinessException ignored) {
                    response.setServerConnectionName(node.getJobName());
                }
            }
            NodeJobSummary summary = node.getJobId() == null
                    ? null
                    : summaries.get(node.getJobId());
            if (summary != null) {
                JobVersion latestVersion = summary.latestVersion();
                response.setJobPublishStatus(summary.job().getPublishStatus());
                if (!NODE_TYPE_SHELL.equals(node.getNodeType())) response.setJobRuntimeMode(summary.job().getRuntimeMode());
                if (NODE_TYPE_FLINK.equals(node.getNodeType())) response.setJobRuntimeName(summary.runtimeName());
                if (com.rayflow.server.model.enums.SchedulerConstants.NODE_TYPE_STARROCKS_SQL.equals(node.getNodeType())) {
                    response.setStarrocksConnectionName(summary.starrocksConnectionName());
                }
                response.setJobLatestVersion(latestVersion == null ? null : latestVersion.getVersionName());
                response.setJobLatestVersionImagePublishStatus(latestVersion == null ? null : latestVersion.getImagePublishStatus());
            }
            return response;
        }).toList();
    }

    private String publishedJobError(SchedulerWorkflowNode node, NodeJobSummary summary, String action) {
        if (summary == null) {
            return "节点 " + node.getNodeKey() + " 绑定的作业不存在或无权限访问";
        }
        Job job = summary.job();
        JobVersion latestVersion = summary.latestVersion();
        if (latestVersion == null) {
            return "节点 " + node.getNodeKey() + " 关联作业 " + job.getJobName()
                    + " 还没有发布版本，请先发布作业后再" + action;
        }
        if (!FlinkK8sMode.isApplication(job)) {
            return null;
        }
        if (PublishStatus.PUBLISHED.value().equalsIgnoreCase(latestVersion.getImagePublishStatus())
                && org.springframework.util.StringUtils.hasText(latestVersion.getImageUri())) {
            return null;
        }
        String imageStatus = org.springframework.util.StringUtils.hasText(latestVersion.getImagePublishStatus())
                ? latestVersion.getImagePublishStatus()
                : "未开始";
        return "节点 " + node.getNodeKey() + " 关联作业 " + job.getJobName()
                + " 的最新发布版本 " + latestVersion.getVersionName()
                + " 镜像尚未构建完成，当前状态: " + imageStatus + "，不能" + action;
    }

    private Map<Long, NodeJobSummary> loadNodeJobSummaries(List<SchedulerWorkflowNode> nodes, Long tenantId) {
        List<Long> jobIds = nodes.stream()
                .map(SchedulerWorkflowNode::getJobId)
                .filter(Objects::nonNull)
                .distinct()
                .toList();
        if (jobIds.isEmpty() || tenantId == null) {
            return Map.of();
        }
        Map<Long, Job> jobsById = jobMapper.selectList(new LambdaQueryWrapper<Job>()
                        .select(Job::getId, Job::getJobName, Job::getPublishStatus,
                                Job::getJobType, Job::getSubmitType, Job::getExecutionMode,
                                Job::getRuntimeMode, Job::getClusterId, Job::getStarrocksConnectionId, Job::getDataSourceConnectionId)
                        .in(Job::getId, jobIds)
                        .eq(Job::getTenantId, tenantId))
                .stream()
                .collect(Collectors.toMap(Job::getId, Function.identity()));
        Map<Long, JobVersion> latestVersionsByJobId = jobVersionMapper
                .selectLatestSummaries(tenantId, jobIds)
                .stream()
                .collect(Collectors.toMap(JobVersion::getJobId, Function.identity()));
        List<Long> clusterIds = jobsById.values().stream()
                .map(Job::getClusterId)
                .filter(Objects::nonNull)
                .distinct()
                .toList();
        Map<Long, String> runtimeNamesById = clusterIds.isEmpty()
                ? Map.of()
                : flinkClusterMapper.selectList(new LambdaQueryWrapper<FlinkCluster>()
                                .select(FlinkCluster::getId, FlinkCluster::getClusterName)
                                .in(FlinkCluster::getId, clusterIds)
                                .and(scope -> scope.eq(FlinkCluster::getTenantId, tenantId)
                                        .or()
                                        .eq(FlinkCluster::getClusterScope, "PLATFORM")))
                        .stream()
                        .collect(Collectors.toMap(FlinkCluster::getId, FlinkCluster::getClusterName));
        List<Long> starRocksConnectionIds = jobsById.values().stream()
                .map(Job::getStarrocksConnectionId)
                .filter(Objects::nonNull)
                .distinct()
                .toList();
        Map<Long, String> starRocksConnectionNamesById = starRocksConnectionIds.isEmpty()
                ? Map.of()
                : starRocksConnectionMapper.selectList(new LambdaQueryWrapper<StarRocksConnection>()
                                .select(StarRocksConnection::getId, StarRocksConnection::getConnectionName)
                                .in(StarRocksConnection::getId, starRocksConnectionIds)
                                .eq(StarRocksConnection::getTenantId, tenantId))
                        .stream()
                        .collect(Collectors.toMap(StarRocksConnection::getId, StarRocksConnection::getConnectionName));
        List<Long> dataSourceIds = jobsById.values().stream()
                .map(Job::getDataSourceConnectionId).filter(Objects::nonNull).distinct().toList();
        Map<Long, String> dataSourceNamesById = dataSourceIds.isEmpty() ? Map.of()
                : dataSourceConnectionMapper.selectList(new LambdaQueryWrapper<DataSourceConnection>()
                                .select(DataSourceConnection::getId, DataSourceConnection::getConnectionName)
                                .in(DataSourceConnection::getId, dataSourceIds)
                                .eq(DataSourceConnection::getTenantId, tenantId))
                        .stream().collect(Collectors.toMap(DataSourceConnection::getId, DataSourceConnection::getConnectionName));
        return jobsById.values().stream()
                .collect(Collectors.toMap(
                        Job::getId,
                        job -> new NodeJobSummary(
                                job,
                                latestVersionsByJobId.get(job.getId()),
                                job.getClusterId() == null ? null : runtimeNamesById.get(job.getClusterId()),
                                job.getDataSourceConnectionId() != null
                                        ? dataSourceNamesById.get(job.getDataSourceConnectionId())
                                        : job.getStarrocksConnectionId() == null
                                        ? null
                                        : starRocksConnectionNamesById.get(job.getStarrocksConnectionId()))));
    }

    private record NodeJobSummary(
            Job job,
            JobVersion latestVersion,
            String runtimeName,
            String starrocksConnectionName) {
    }

    private SchedulerNodeRequest toNodeRequest(SchedulerWorkflowNode node) {
        SchedulerNodeRequest request = new SchedulerNodeRequest();
        request.setNodeKey(node.getNodeKey());
        request.setNodeType(node.getNodeType());
        request.setJobId(node.getJobId());
        request.setMaxRetries(node.getMaxRetries());
        request.setRetryInterval(node.getRetryInterval());
        request.setStartDelaySeconds(node.getStartDelaySeconds());
        request.setDownstreamDelaySeconds(node.getDownstreamDelaySeconds());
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

    private SchedulerNodeRequest toNodeRequest(SchedulerNodeResponse node) {
        SchedulerNodeRequest request = new SchedulerNodeRequest();
        request.setNodeKey(node.getNodeKey());
        request.setNodeType(node.getNodeType());
        request.setJobId(node.getJobId());
        request.setMaxRetries(node.getMaxRetries());
        request.setRetryInterval(node.getRetryInterval());
        request.setStartDelaySeconds(node.getStartDelaySeconds());
        request.setDownstreamDelaySeconds(node.getDownstreamDelaySeconds());
        request.setTimeoutMinutes(node.getTimeoutMinutes());
        request.setOnTimeout(node.getOnTimeout());
        request.setExecutionEnabled(node.getExecutionEnabled());
        request.setPositionX(node.getPositionX());
        request.setPositionY(node.getPositionY());
        return request;
    }

    private SchedulerEdgeRequest toEdgeRequest(SchedulerEdgeResponse edge) {
        SchedulerEdgeRequest request = new SchedulerEdgeRequest();
        request.setFromNodeKey(edge.getFromNodeKey());
        request.setToNodeKey(edge.getToNodeKey());
        request.setStrategy(edge.getStrategy());
        return request;
    }

    private SchedulerVariableRequest toVariableRequest(SchedulerVariableResponse variable) {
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

    private static List<SchedulerWorkflowNode> safeNodeEntities(List<SchedulerWorkflowNode> nodes) {
        return nodes == null ? List.of() : nodes;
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
