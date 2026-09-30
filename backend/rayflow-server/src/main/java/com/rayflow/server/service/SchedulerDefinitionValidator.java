package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.request.scheduler.SchedulerDefinitionRequest;
import com.rayflow.server.model.request.scheduler.SchedulerEdgeRequest;
import com.rayflow.server.model.request.scheduler.SchedulerNodeRequest;
import com.rayflow.server.model.request.scheduler.SchedulerVariableRequest;
import com.rayflow.server.model.response.scheduler.SchedulerValidationResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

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
public class SchedulerDefinitionValidator {

    private final JobService jobService;
    private final ServerConnectionService serverConnectionService;

    public SchedulerValidationResponse validate(SchedulerDefinitionRequest request) {
        return validate(request, null);
    }

    public SchedulerValidationResponse validate(SchedulerDefinitionRequest request, Long tenantId) {
        return validate(request, tenantId, true);
    }

    /** Validate a portable definition before workspace job references are mapped. */
    public SchedulerValidationResponse validateStructure(SchedulerDefinitionRequest request) {
        return validate(request, null, false);
    }

    private SchedulerValidationResponse validate(SchedulerDefinitionRequest request, Long tenantId, boolean validateJobs) {
        List<String> errors = new ArrayList<>();
        List<String> warnings = new ArrayList<>();
        List<SchedulerNodeRequest> nodes = safeNodes(request);
        List<SchedulerEdgeRequest> edges = safeEdges(request);
        List<SchedulerVariableRequest> variables = safeVariables(request);

        if (nodes.isEmpty()) {
            warnings.add("当前工作流没有节点，保存草稿可通过，但不能发布或运行");
        }

        Set<String> nodeKeys = validateNodes(nodes, tenantId, validateJobs, errors);
        validateEdges(edges, nodeKeys, errors);
        validateVariables(variables, errors);

        return SchedulerValidationResponse.builder()
                .valid(errors.isEmpty())
                .errors(errors)
                .warnings(warnings)
                .build();
    }

    private Set<String> validateNodes(List<SchedulerNodeRequest> nodes, Long tenantId, boolean validateJobs, List<String> errors) {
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
            if (com.rayflow.server.model.enums.SchedulerConstants.NODE_TYPE_STARROCKS_SQL.equals(node.getNodeType())) {
                validateStarRocksSqlJobNode(node, nodeKey, tenantId, validateJobs, errors);
                continue;
            }
            if (!validateJobs) continue;
            if (com.rayflow.server.model.enums.SchedulerConstants.NODE_TYPE_SHELL.equals(node.getNodeType())) {
                validateShellNode(node, nodeKey, tenantId, errors);
            } else if (node.getJobId() == null) {
                errors.add("节点 " + nodeKey + " 未绑定 Flink 作业");
            } else {
                try {
                    if (tenantId == null) {
                        jobService.getRequired(node.getJobId());
                    } else {
                        jobService.getRequiredForTenant(node.getJobId(), tenantId);
                    }
                } catch (BusinessException e) {
                    if (e.getCode() == ResultCode.NOT_FOUND.getCode()
                            || e.getCode() == ResultCode.FORBIDDEN.getCode()) {
                        errors.add("节点 " + nodeKey + " 绑定的 Flink 作业不存在或无权限访问");
                    } else {
                        errors.add("节点 " + nodeKey + " 校验 Flink 作业失败: " + e.getMessage());
                    }
                }
            }
        }
        if (!duplicateNodes.isEmpty()) {
            errors.add("节点标识重复: " + String.join(", ", duplicateNodes));
        }
        return nodeKeys;
    }

    private void validateStarRocksSqlJobNode(SchedulerNodeRequest node, String nodeKey, Long tenantId, boolean validateJobs, List<String> errors) {
        if (!validateJobs) return;
        if (node.getJobId() == null) {
            errors.add("节点 " + nodeKey + " 未绑定 StarRocks SQL 作业");
            return;
        }
        try {
            Job job = tenantId == null
                    ? jobService.getRequired(node.getJobId())
                    : jobService.getRequiredForTenant(node.getJobId(), tenantId);
            if (!"STARROCKS_SQL".equalsIgnoreCase(job.getJobType())) {
                errors.add("节点 " + nodeKey + " 只能绑定 StarRocks SQL 作业");
            } else if (job.getPublishStatus() == null || !"PUBLISHED".equalsIgnoreCase(job.getPublishStatus())) {
                errors.add("节点 " + nodeKey + " 绑定的 StarRocks SQL 作业尚未发布");
            }
        } catch (BusinessException e) {
            errors.add("节点 " + nodeKey + " 绑定的 StarRocks SQL 作业不存在或无权限访问");
        }
    }

    private void validateShellNode(SchedulerNodeRequest node, String nodeKey, Long tenantId, List<String> errors) {
        if (node.getJobId() == null) {
            errors.add("节点 " + nodeKey + " 未绑定 Shell 作业");
            return;
        }
        try {
            com.rayflow.server.model.entity.Job job = tenantId == null
                    ? jobService.getRequired(node.getJobId())
                    : jobService.getRequiredForTenant(node.getJobId(), tenantId);
            if (!com.rayflow.server.model.enums.SchedulerConstants.NODE_TYPE_SHELL.equalsIgnoreCase(job.getJobType())) {
                errors.add("节点 " + nodeKey + " 绑定的不是 Shell 作业");
                return;
            }
            if (job.getServerConnectionId() == null) {
                errors.add("节点 " + nodeKey + " 的 Shell 作业未绑定目标服务器");
            } else if (tenantId != null) {
                serverConnectionService.getRequiredForTenant(job.getServerConnectionId(), tenantId);
            }
        } catch (BusinessException e) {
            errors.add("节点 " + nodeKey + " 绑定的 Shell 作业或服务器不存在或无权限访问");
        }
    }

    private void validateEdges(List<SchedulerEdgeRequest> edges, Set<String> nodeKeys, List<String> errors) {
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
    }

    private void validateVariables(List<SchedulerVariableRequest> variables, List<String> errors) {
        Set<String> variableKeys = new LinkedHashSet<>();
        for (SchedulerVariableRequest variable : variables) {
            String key = normalize(variable.getVariableKey());
            if (StringUtils.hasText(key) && !variableKeys.add(key)) {
                errors.add("变量名重复: " + key);
            }
        }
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
}
