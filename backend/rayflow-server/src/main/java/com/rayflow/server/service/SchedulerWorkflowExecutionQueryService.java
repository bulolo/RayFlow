package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.SchedulerExecutionMapper;
import com.rayflow.server.mapper.SchedulerNodeExecutionMapper;
import com.rayflow.server.mapper.SchedulerWorkflowVersionMapper;
import com.rayflow.server.model.entity.SchedulerExecution;
import com.rayflow.server.model.entity.SchedulerExecutionLog;
import com.rayflow.server.model.entity.SchedulerNodeExecution;
import com.rayflow.server.model.entity.SchedulerWorkflowVersion;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.response.scheduler.SchedulerExecutionResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

@Slf4j
@Service
@RequiredArgsConstructor
public class SchedulerWorkflowExecutionQueryService {

    private final SchedulerExecutionMapper executionMapper;
    private final SchedulerNodeExecutionMapper nodeExecutionMapper;
    private final SchedulerWorkflowVersionMapper versionMapper;
    private final SchedulerExecutionLogService executionLogService;
    private final UserService userService;
    private final ObjectMapper objectMapper;

    public IPage<SchedulerExecution> pageExecutions(Page<SchedulerExecution> page, Long tenantId, Long workflowId, String status) {
        return executionMapper.selectPage(page, new LambdaQueryWrapper<SchedulerExecution>()
                .eq(SchedulerExecution::getTenantId, tenantId)
                .eq(workflowId != null, SchedulerExecution::getWorkflowId, workflowId)
                .eq(StringUtils.hasText(status), SchedulerExecution::getStatus, status)
                .orderByDesc(SchedulerExecution::getId));
    }

    public List<SchedulerExecution> listExecutions(Long tenantId, Long workflowId, String status) {
        return executionMapper.selectList(new LambdaQueryWrapper<SchedulerExecution>()
                .eq(SchedulerExecution::getTenantId, tenantId)
                .eq(workflowId != null, SchedulerExecution::getWorkflowId, workflowId)
                .eq(StringUtils.hasText(status), SchedulerExecution::getStatus, status)
                .orderByDesc(SchedulerExecution::getId));
    }

    public Page<SchedulerExecutionResponse> pageExecutionResponses(
            Page<SchedulerExecution> page, Long tenantId, Long workflowId, String status) {
        IPage<SchedulerExecution> executions = pageExecutions(page, tenantId, workflowId, status);
        Map<Long, String> creatorNames = creatorNames(executions.getRecords());
        Page<SchedulerExecutionResponse> responsePage = new Page<>(
                executions.getCurrent(), executions.getSize(), executions.getTotal());
        responsePage.setRecords(executions.getRecords().stream()
                .map(execution -> SchedulerExecutionResponse.from(execution, creatorNames.get(execution.getCreatedBy())))
                .toList());
        return responsePage;
    }

    public List<SchedulerExecutionResponse> listExecutionResponses(Long tenantId, Long workflowId, String status) {
        List<SchedulerExecution> executions = listExecutions(tenantId, workflowId, status);
        Map<Long, String> creatorNames = creatorNames(executions);
        return executions.stream()
                .map(execution -> SchedulerExecutionResponse.from(execution, creatorNames.get(execution.getCreatedBy())))
                .toList();
    }

    public List<SchedulerNodeExecution> listNodeExecutions(SchedulerExecution execution, Long tenantId) {
        List<SchedulerNodeExecution> rows = nodeExecutionMapper.selectList(new LambdaQueryWrapper<SchedulerNodeExecution>()
                .eq(SchedulerNodeExecution::getExecutionId, execution.getId())
                .eq(SchedulerNodeExecution::getTenantId, tenantId)
                .orderByAsc(SchedulerNodeExecution::getId));
        Map<String, Integer> workflowOrder = workflowNodeOrder(execution);
        return rows.stream()
                .sorted(Comparator
                        .comparingInt((SchedulerNodeExecution row) ->
                                workflowOrder.getOrDefault(row.getNodeKey(), Integer.MAX_VALUE))
                        .thenComparing(SchedulerNodeExecution::getId,
                                Comparator.nullsLast(Comparator.naturalOrder())))
                .toList();
    }

    public List<SchedulerExecutionLog> listExecutionLogs(Long executionId, Long tenantId) {
        return executionLogService.listExecutionLogs(executionId, tenantId);
    }

    public String creatorName(Long userId) {
        if (userId == null) {
            return null;
        }
        return userDisplayNames(Set.of(userId)).get(userId);
    }

    private Map<String, Integer> workflowNodeOrder(SchedulerExecution execution) {
        Map<String, Integer> order = new HashMap<>();
        if (execution == null || execution.getVersionId() == null) {
            return order;
        }
        SchedulerWorkflowVersion version = versionMapper.selectById(execution.getVersionId());
        if (version == null || !StringUtils.hasText(version.getSnapshotJson())) {
            return order;
        }
        try {
            JsonNode snapshot = objectMapper.readTree(version.getSnapshotJson());
            JsonNode nodes = snapshot.path("nodes");
            if (!nodes.isArray()) {
                return order;
            }

            List<String> nodeKeys = new ArrayList<>();
            for (JsonNode node : nodes) {
                String nodeKey = node.path("nodeKey").asText(null);
                if (StringUtils.hasText(nodeKey)) {
                    nodeKeys.add(nodeKey);
                }
            }
            List<SchedulerDagOrder.Edge> edges = snapshotEdges(snapshot.path("edges"), nodeKeys);
            Map<String, Integer> topologyOrder = new LinkedHashMap<>();
            for (String nodeKey : SchedulerDagOrder.topologicalOrder(nodeKeys, edges)) {
                topologyOrder.put(nodeKey, topologyOrder.size());
            }
            nodeKeys.forEach(nodeKey -> topologyOrder.putIfAbsent(nodeKey, topologyOrder.size()));
            return topologyOrder;
        } catch (JsonProcessingException e) {
            log.warn("Failed to parse workflow version node order: executionId={}, versionId={}",
                    execution.getId(), execution.getVersionId(), e);
            return order;
        }
    }

    private static List<SchedulerDagOrder.Edge> snapshotEdges(JsonNode edges, List<String> nodeKeys) {
        if (!edges.isArray()) {
            return List.of();
        }
        Set<String> availableKeys = new LinkedHashSet<>(nodeKeys);
        Set<SchedulerDagOrder.Edge> uniqueEdges = new LinkedHashSet<>();
        for (JsonNode edge : edges) {
            SchedulerDagOrder.Edge graphEdge = new SchedulerDagOrder.Edge(
                    edge.path("fromNodeKey").asText(null), edge.path("toNodeKey").asText(null));
            if (availableKeys.contains(graphEdge.from()) && availableKeys.contains(graphEdge.to())) {
                uniqueEdges.add(graphEdge);
            }
        }
        return List.copyOf(uniqueEdges);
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
                .collect(Collectors.toMap(User::getId, SchedulerWorkflowExecutionQueryService::displayName,
                        (left, right) -> left));
    }

    private static String displayName(User user) {
        return StringUtils.hasText(user.getNickname()) ? user.getNickname() : user.getUsername();
    }
}
