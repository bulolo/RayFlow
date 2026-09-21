package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.SchedulerNodeExecution;
import com.rayflow.server.model.entity.SchedulerWorkflowEdge;
import com.rayflow.server.model.entity.SchedulerWorkflowNode;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static com.rayflow.server.model.enums.SchedulerConstants.EDGE_STRATEGY_WAIT_ENDED;
import static com.rayflow.server.model.enums.SchedulerConstants.EDGE_STRATEGY_WAIT_FAILED;
import static com.rayflow.server.model.enums.SchedulerConstants.EDGE_STRATEGY_WAIT_SUCCESS;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_FAILED;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_SKIPPED;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_SUCCESS;

@Component
public class SchedulerWorkflowGraphPolicy {

    public List<String> topologicalOrder(List<SchedulerWorkflowNode> nodes, List<SchedulerWorkflowEdge> edges) {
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

    public boolean dependenciesSatisfied(
            String nodeKey,
            List<SchedulerWorkflowEdge> edges,
            Map<String, SchedulerNodeExecution> nodeExecutions) {
        return dependenciesSatisfied(nodeKey, edges, nodeExecutions, false);
    }

    /**
     * Evaluates inbound edges while optionally allowing the workflow-level
     * CONTINUE_NEXT policy to pass a failed upstream through the default
     * WAIT_SUCCESS edge. Explicit WAIT_FAILED/WAIT_ENDED strategies retain
     * their own semantics.
     */
    public boolean dependenciesSatisfied(
            String nodeKey,
            List<SchedulerWorkflowEdge> edges,
            Map<String, SchedulerNodeExecution> nodeExecutions,
            boolean allowFailedUpstream) {
        List<SchedulerWorkflowEdge> inboundEdges = edges.stream()
                .filter(edge -> nodeKey.equals(edge.getToNodeKey()))
                .toList();
        if (inboundEdges.isEmpty()) {
            return true;
        }
        for (SchedulerWorkflowEdge edge : inboundEdges) {
            SchedulerNodeExecution upstreamExecution = nodeExecutions.get(edge.getFromNodeKey());
            if (upstreamExecution == null
                    || !edgeConditionSatisfied(edge, upstreamExecution.getStatus(), allowFailedUpstream)) {
                return false;
            }
        }
        return true;
    }

    private static boolean edgeConditionSatisfied(
            SchedulerWorkflowEdge edge, String upstreamStatus, boolean allowFailedUpstream) {
        String strategy = defaultString(edge.getStrategy(), EDGE_STRATEGY_WAIT_SUCCESS);
        if (EDGE_STRATEGY_WAIT_FAILED.equals(strategy)) {
            return EXECUTION_STATUS_FAILED.equals(upstreamStatus);
        }
        if (EDGE_STRATEGY_WAIT_ENDED.equals(strategy)) {
            return EXECUTION_STATUS_SUCCESS.equals(upstreamStatus)
                    || EXECUTION_STATUS_FAILED.equals(upstreamStatus)
                    || EXECUTION_STATUS_SKIPPED.equals(upstreamStatus);
        }
        return EXECUTION_STATUS_SUCCESS.equals(upstreamStatus)
                || EXECUTION_STATUS_SKIPPED.equals(upstreamStatus)
                || (allowFailedUpstream && EXECUTION_STATUS_FAILED.equals(upstreamStatus));
    }

    private static String defaultString(String value, String fallback) {
        return StringUtils.hasText(value) ? value.trim() : fallback;
    }
}
