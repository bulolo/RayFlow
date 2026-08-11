package com.rayflow.server.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.DebeziumCdcJobMapper;
import com.rayflow.server.mapper.DebeziumCdcJobDeploymentMapper;
import com.rayflow.server.mapper.DebeziumConnectorMapper;
import com.rayflow.server.model.entity.DebeziumCdcJob;
import com.rayflow.server.model.entity.DebeziumCdcJobDeployment;
import com.rayflow.server.model.entity.DebeziumConnector;
import com.rayflow.server.model.enums.ResourceStatus;
import com.rayflow.server.model.response.resource.DebeziumRemoteConnectorResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

@Slf4j
@Service
@RequiredArgsConstructor
public class DebeziumConnectorService extends ServiceImpl<DebeziumConnectorMapper, DebeziumConnector> {

    private static final Duration CONNECT_TIMEOUT = Duration.ofSeconds(3);

    private final TenantAccessService tenantAccessService;
    private final DebeziumCdcJobMapper jobMapper;
    private final DebeziumCdcJobDeploymentMapper deploymentMapper;
    private final ObjectMapper objectMapper;
    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(CONNECT_TIMEOUT)
            .build();

    public List<DebeziumConnector> listCurrentTenantConnectors() {
        return buildTenantConnectorQuery(null).list();
    }

    public List<DebeziumConnector> listCurrentTenantConnectors(String keyword) {
        return buildTenantConnectorQuery(keyword).list();
    }

    public IPage<DebeziumConnector> pageCurrentTenantConnectors(Page<DebeziumConnector> page, String keyword) {
        return buildTenantConnectorQuery(keyword).page(page);
    }

    public DebeziumConnector getRequired(Long id) {
        DebeziumConnector connector = lambdaQuery()
                .eq(DebeziumConnector::getId, id)
                .eq(DebeziumConnector::getTenantId, tenantAccessService.requireCurrentTenantId())
                .last("LIMIT 1")
                .one();
        if (connector == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return connector;
    }

    public void createConnector(DebeziumConnector connector) {
        validateConnector(connector, null);
        connector.setTenantId(tenantAccessService.requireCurrentTenantId());
        connector.setStatus(normalizeStatus(connector.getStatus()));
        connector.setConnectionStatus("UNTESTED");
        save(connector);
    }

    public void updateConnector(Long id, DebeziumConnector connector) {
        DebeziumConnector existing = getRequired(id);
        validateConnector(connector, id);
        connector.setId(existing.getId());
        connector.setTenantId(existing.getTenantId());
        connector.setStatus(normalizeStatus(connector.getStatus()));
        connector.setConnectionStatus(existing.getConnectionStatus());
        updateById(connector);
    }

    public void deleteConnector(Long id) {
        DebeziumConnector connector = getRequired(id);
        removeById(connector.getId());
    }

    public boolean checkConnector(Long id) {
        DebeziumConnector connector = getRequired(id);
        boolean ok = requestConnectorStatus(connector);
        updateStatus(connector, ok);
        return ok;
    }

    public List<DebeziumRemoteConnectorResponse> listRemoteConnectors(Long id) {
        DebeziumConnector connector = getRequired(id);
        return enrichAssociatedJobs(connector, listRemoteConnectorStatuses(connector));
    }

    List<DebeziumRemoteConnectorResponse> listRemoteConnectorStatuses(DebeziumConnector connector) {
        try {
            HttpRequest request = HttpRequest.newBuilder()
                    .uri(resolveConnectUri(connector, "/connectors?expand=status&expand=info"))
                    .timeout(Duration.ofSeconds(8))
                    .GET()
                    .build();
            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                        "读取 Debezium Connect 任务失败，HTTP " + response.statusCode());
            }
            return parseRemoteConnectors(response.body());
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            log.warn("Failed to list remote Debezium connectors: connectorId={}, name={}",
                    connector.getId(), connector.getConnectorName(), e);
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "读取 Debezium Connect 任务失败：" + e.getMessage());
        }
    }

    private List<DebeziumRemoteConnectorResponse> enrichAssociatedJobs(
            DebeziumConnector connector,
            List<DebeziumRemoteConnectorResponse> remoteConnectors) {
        if (remoteConnectors.isEmpty()) {
            return remoteConnectors;
        }
        Map<String, DebeziumCdcJobDeployment> deploymentsByRemoteName = deploymentMapper.selectList(
                        new LambdaQueryWrapper<DebeziumCdcJobDeployment>()
                                .select(DebeziumCdcJobDeployment::getJobId, DebeziumCdcJobDeployment::getRemoteName,
                                        DebeziumCdcJobDeployment::getUpdatedAt)
                                .eq(DebeziumCdcJobDeployment::getTenantId, connector.getTenantId())
                                .eq(DebeziumCdcJobDeployment::getConnectorId, connector.getId())
                                .isNotNull(DebeziumCdcJobDeployment::getRemoteName)
                                .orderByDesc(DebeziumCdcJobDeployment::getUpdatedAt))
                .stream()
                .collect(Collectors.toMap(
                        DebeziumCdcJobDeployment::getRemoteName,
                        Function.identity(),
                        (latest, ignored) -> latest));
        List<Long> associatedJobIds = deploymentsByRemoteName.values().stream()
                .map(DebeziumCdcJobDeployment::getJobId)
                .distinct()
                .toList();
        Map<Long, String> jobNamesById = associatedJobIds.isEmpty()
                ? Map.of()
                : jobMapper.selectList(new LambdaQueryWrapper<DebeziumCdcJob>()
                                .select(DebeziumCdcJob::getId, DebeziumCdcJob::getJobName)
                                .eq(DebeziumCdcJob::getTenantId, connector.getTenantId())
                                .in(DebeziumCdcJob::getId, associatedJobIds))
                        .stream()
                        .collect(Collectors.toMap(DebeziumCdcJob::getId, DebeziumCdcJob::getJobName));
        remoteConnectors.forEach(remote -> {
            DebeziumCdcJobDeployment deployment = deploymentsByRemoteName.get(remote.getName());
            if (deployment != null) {
                remote.setAssociatedJobId(deployment.getJobId());
                remote.setAssociatedJobName(jobNamesById.get(deployment.getJobId()));
            }
        });
        return remoteConnectors;
    }

    public boolean pauseRemoteConnector(Long id, String connectorName) {
        return requestRemoteConnectorAction(id, connectorName, "/pause", "PUT");
    }

    public boolean resumeRemoteConnector(Long id, String connectorName) {
        return requestRemoteConnectorAction(id, connectorName, "/resume", "PUT");
    }

    public boolean restartRemoteConnector(Long id, String connectorName) {
        return requestRemoteConnectorAction(id, connectorName, "/restart?includeTasks=true", "POST");
    }

    public boolean deleteRemoteConnector(Long id, String connectorName) {
        boolean ok = requestRemoteConnectorAction(id, connectorName, "", "DELETE");
        if (ok) {
            markRemoteConnectorUninstalled(id, connectorName);
        }
        return ok;
    }

    public boolean restartRemoteConnectorTask(Long id, String connectorName, Integer taskId) {
        if (taskId == null || taskId < 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Task ID 不合法");
        }
        return requestRemoteConnectorAction(id, connectorName, "/tasks/" + taskId + "/restart", "POST");
    }

    private com.baomidou.mybatisplus.extension.conditions.query.LambdaQueryChainWrapper<DebeziumConnector> buildTenantConnectorQuery(String keyword) {
        String normalizedKeyword = StringUtils.hasText(keyword) ? keyword.trim() : null;
        return lambdaQuery()
                .eq(DebeziumConnector::getTenantId, tenantAccessService.requireCurrentTenantId())
                .and(StringUtils.hasText(normalizedKeyword), query -> query
                        .like(DebeziumConnector::getConnectorName, normalizedKeyword)
                        .or()
                        .like(DebeziumConnector::getConnectUrl, normalizedKeyword)
                        .or()
                        .like(DebeziumConnector::getDescription, normalizedKeyword)
                        .or()
                        .like(DebeziumConnector::getConnectionStatus, normalizedKeyword)
                        .or()
                        .like(DebeziumConnector::getStatus, normalizedKeyword))
                .orderByDesc(DebeziumConnector::getId);
    }

    private void validateConnector(DebeziumConnector connector, Long currentId) {
        if (!StringUtils.hasText(connector.getConnectorName())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Debezium 连接器名称不能为空");
        }
        if (!StringUtils.hasText(connector.getConnectUrl())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Kafka Connect 地址不能为空");
        }
        Long duplicateCount = lambdaQuery()
                .eq(DebeziumConnector::getTenantId, tenantAccessService.requireCurrentTenantId())
                .eq(DebeziumConnector::getConnectorName, connector.getConnectorName())
                .ne(currentId != null, DebeziumConnector::getId, currentId)
                .count();
        if (duplicateCount > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Debezium 连接器名称已存在");
        }
    }

    String normalizeStatus(String status) {
        return StringUtils.hasText(status) ? status : ResourceStatus.ACTIVE.value();
    }

    private boolean requestConnectorStatus(DebeziumConnector connector) {
        try {
            HttpRequest request = HttpRequest.newBuilder()
                    .uri(resolveConnectUri(connector, "/connectors"))
                    .timeout(CONNECT_TIMEOUT)
                    .GET()
                    .build();
            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            return response.statusCode() >= 200 && response.statusCode() < 300;
        } catch (Exception e) {
            log.warn("Failed to check Debezium connector: {}", connector.getConnectorName(), e);
            return false;
        }
    }

    URI resolveConnectUri(DebeziumConnector connector, String path) {
        String base = connector.getConnectUrl().trim();
        if (base.endsWith("/")) {
            base = base.substring(0, base.length() - 1);
        }
        return URI.create(base + path);
    }

    URI resolveRemoteConnectorUri(DebeziumConnector connector, String connectorName, String suffix) {
        String encodedName = URLEncoder.encode(requireRemoteConnectorName(connectorName), StandardCharsets.UTF_8)
                .replace("+", "%20");
        return resolveConnectUri(connector, "/connectors/" + encodedName + suffix);
    }

    private String requireRemoteConnectorName(String connectorName) {
        if (!StringUtils.hasText(connectorName)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "远端连接器名称不能为空");
        }
        return connectorName.trim();
    }

    private boolean requestRemoteConnectorAction(Long id, String connectorName, String suffix, String method) {
        DebeziumConnector connector = getRequired(id);
        try {
            HttpRequest.Builder builder = HttpRequest.newBuilder()
                    .uri(resolveRemoteConnectorUri(connector, connectorName, suffix))
                    .timeout(CONNECT_TIMEOUT);
            HttpRequest request = switch (method) {
                case "DELETE" -> builder.DELETE().build();
                case "PUT" -> builder.PUT(HttpRequest.BodyPublishers.noBody()).build();
                default -> builder.POST(HttpRequest.BodyPublishers.noBody()).build();
            };
            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() >= 200 && response.statusCode() < 300) {
                return true;
            }
            log.warn("Failed to operate remote Debezium connector: connectorId={}, remoteName={}, method={}, suffix={}, status={}, body={}",
                    id, connectorName, method, suffix, response.statusCode(), response.body());
            return false;
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            log.warn("Failed to operate remote Debezium connector: connectorId={}, remoteName={}, method={}, suffix={}",
                    id, connectorName, method, suffix, e);
            return false;
        }
    }

    private void markRemoteConnectorUninstalled(Long connectorId, String connectorName) {
        List<DebeziumCdcJobDeployment> deployments = deploymentMapper.selectList(new LambdaQueryWrapper<DebeziumCdcJobDeployment>()
                .eq(DebeziumCdcJobDeployment::getTenantId, tenantAccessService.requireCurrentTenantId())
                .eq(DebeziumCdcJobDeployment::getConnectorId, connectorId)
                .eq(DebeziumCdcJobDeployment::getRemoteName, requireRemoteConnectorName(connectorName)));
        for (DebeziumCdcJobDeployment deployment : deployments) {
            deployment.setDeploymentStatus("UNINSTALLED");
            deployment.setRemoteState("DESTROYED");
            deployment.setLastError(null);
            deploymentMapper.updateById(deployment);
        }
    }

    List<DebeziumRemoteConnectorResponse> parseRemoteConnectors(String body) throws Exception {
        JsonNode root = objectMapper.readTree(body);
        List<DebeziumRemoteConnectorResponse> connectors = new ArrayList<>();
        if (root.isArray()) {
            for (JsonNode nameNode : root) {
                connectors.add(DebeziumRemoteConnectorResponse.builder()
                        .name(nameNode.asText())
                        .tasks(List.of())
                        .build());
            }
            return connectors;
        }
        if (!root.isObject()) {
            return connectors;
        }
        Iterator<Map.Entry<String, JsonNode>> fields = root.fields();
        while (fields.hasNext()) {
            Map.Entry<String, JsonNode> field = fields.next();
            JsonNode connectorNode = field.getValue();
            JsonNode status = connectorNode.path("status");
            JsonNode info = connectorNode.path("info");
            JsonNode config = info.path("config");
            JsonNode connectorStatus = status.path("connector");
            connectors.add(DebeziumRemoteConnectorResponse.builder()
                    .name(firstText(status.path("name"), info.path("name"), field.getKey()))
                    .connectorClass(textOrNull(config.path("connector.class")))
                    .type(firstText(info.path("type"), status.path("type"), null))
                    .state(textOrNull(connectorStatus.path("state")))
                    .workerId(textOrNull(connectorStatus.path("worker_id")))
                    .tasks(parseRemoteTasks(status.path("tasks")))
                    .build());
        }
        return connectors.stream()
                .sorted((left, right) -> String.valueOf(left.getName()).compareToIgnoreCase(String.valueOf(right.getName())))
                .toList();
    }

    private List<DebeziumRemoteConnectorResponse.Task> parseRemoteTasks(JsonNode tasksNode) {
        if (!tasksNode.isArray()) {
            return List.of();
        }
        List<DebeziumRemoteConnectorResponse.Task> tasks = new ArrayList<>();
        for (JsonNode taskNode : tasksNode) {
            tasks.add(DebeziumRemoteConnectorResponse.Task.builder()
                    .id(taskNode.path("id").isNumber() ? taskNode.path("id").asInt() : null)
                    .state(textOrNull(taskNode.path("state")))
                    .workerId(textOrNull(taskNode.path("worker_id")))
                    .trace(textOrNull(taskNode.path("trace")))
                    .build());
        }
        return tasks;
    }

    private String firstText(JsonNode first, JsonNode second, String fallback) {
        String firstValue = textOrNull(first);
        if (StringUtils.hasText(firstValue)) {
            return firstValue;
        }
        String secondValue = textOrNull(second);
        return StringUtils.hasText(secondValue) ? secondValue : fallback;
    }

    private String textOrNull(JsonNode node) {
        if (node == null || node.isMissingNode() || node.isNull()) {
            return null;
        }
        String value = node.asText();
        return StringUtils.hasText(value) ? value : null;
    }

    private void updateStatus(DebeziumConnector connector, boolean ok) {
        String nextStatus = ok ? ResourceStatus.ACTIVE.value() : ResourceStatus.UNREACHABLE.value();
        if (!nextStatus.equals(connector.getConnectionStatus())) {
            connector.setConnectionStatus(nextStatus);
            updateById(connector);
        }
    }
}
