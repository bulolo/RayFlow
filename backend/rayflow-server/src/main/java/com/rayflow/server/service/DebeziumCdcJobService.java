package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.DebeziumCdcJobMapper;
import com.rayflow.server.mapper.DebeziumCdcJobDeploymentMapper;
import com.rayflow.server.model.entity.DebeziumCdcJob;
import com.rayflow.server.model.entity.DebeziumCdcJobDeployment;
import com.rayflow.server.model.entity.DebeziumConnector;
import com.rayflow.server.model.enums.ResourceStatus;
import com.rayflow.server.model.response.resource.DebeziumCdcJobResponse;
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
import java.time.LocalDateTime;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

@Slf4j
@Service
@RequiredArgsConstructor
public class DebeziumCdcJobService extends ServiceImpl<DebeziumCdcJobMapper, DebeziumCdcJob> {

    private static final Duration CONNECT_TIMEOUT = Duration.ofSeconds(8);

    private final TenantAccessService tenantAccessService;
    private final DebeziumConnectorService debeziumConnectorService;
    private final DebeziumCdcJobDeploymentMapper deploymentMapper;
    private final ObjectMapper objectMapper;
    private final DebeziumCdcSourceTableCheckService cdcSourceTableCheckService;
    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(3))
            .build();

    public List<DebeziumCdcJobResponse> listCurrentTenantJobs() {
        List<DebeziumCdcJob> jobs = buildTenantJobQuery().list();
        Map<Long, List<DebeziumCdcJobResponse.DebeziumDeployment>> deploymentsByJobId = loadDeployments(jobs);
        return jobs.stream()
                .map(job -> toResponse(job, deploymentsByJobId))
                .toList();
    }

    public IPage<DebeziumCdcJobResponse> pageCurrentTenantJobs(Page<DebeziumCdcJob> page) {
        IPage<DebeziumCdcJob> jobs = buildTenantJobQuery().page(page);
        Map<Long, List<DebeziumCdcJobResponse.DebeziumDeployment>> deploymentsByJobId = loadDeployments(jobs.getRecords());
        return jobs.convert(job -> toResponse(job, deploymentsByJobId));
    }

    public DebeziumCdcJob getRequired(Long id) {
        DebeziumCdcJob job = lambdaQuery()
                .eq(DebeziumCdcJob::getId, id)
                .eq(DebeziumCdcJob::getTenantId, tenantAccessService.requireCurrentTenantId())
                .last("LIMIT 1")
                .one();
        if (job == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return job;
    }

    public DebeziumCdcJobResponse getResponse(Long id) {
        DebeziumCdcJob job = getRequired(id);
        return toResponse(job, loadDeployments(List.of(job)));
    }

    public void createJob(DebeziumCdcJob job) {
        validateJob(job, null);
        job.setTenantId(tenantAccessService.requireCurrentTenantId());
        job.setConfig(normalizeConfig(job));
        job.setStatus(normalizeStatus(job.getStatus()));
        save(job);
    }

    public void updateJob(Long id, DebeziumCdcJob job) {
        DebeziumCdcJob existing = getRequired(id);
        validateJob(job, id);
        job.setId(existing.getId());
        job.setTenantId(existing.getTenantId());
        job.setConfig(normalizeConfig(job));
        job.setStatus(normalizeStatus(job.getStatus()));
        updateById(job);
    }

    public void deleteJob(Long id) {
        DebeziumCdcJob job = getRequired(id);
        removeById(job.getId());
    }

    public boolean deployJob(Long id, Long connectorId) {
        DebeziumCdcJob job = getRequired(id);
        if (ResourceStatus.INACTIVE.value().equals(job.getStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "CDC 作业已停用，不能部署");
        }
        DebeziumConnector connector = debeziumConnectorService.getRequired(connectorId);
        if (hasActiveDeployment(job.getId(), connector.getId())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "CDC 作业已部署到该连接器服务，请先卸载后再重新部署");
        }
        boolean ok = putJobConfig(connector, job);
        upsertDeployment(job, connector, ok ? "DEPLOYED" : "FAILED", null, ok ? null : "部署到 Debezium Connect 失败", ok);
        return ok;
    }

    public boolean uninstallJob(Long id, Long connectorId) {
        DebeziumCdcJob job = getRequired(id);
        DebeziumConnector connector = debeziumConnectorService.getRequired(connectorId);
        DebeziumCdcJobDeployment deployment = deploymentMapper.selectOne(new LambdaQueryWrapper<DebeziumCdcJobDeployment>()
                .eq(DebeziumCdcJobDeployment::getTenantId, tenantAccessService.requireCurrentTenantId())
                .eq(DebeziumCdcJobDeployment::getJobId, job.getId())
                .eq(DebeziumCdcJobDeployment::getConnectorId, connector.getId())
                .last("LIMIT 1"));
        if (deployment == null || "UNINSTALLED".equalsIgnoreCase(deployment.getDeploymentStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "该 CDC 作业在所选连接器服务上没有可卸载部署");
        }
        String remoteName = StringUtils.hasText(deployment.getRemoteName()) ? deployment.getRemoteName() : job.getJobName();
        return debeziumConnectorService.deleteRemoteConnector(connector.getId(), remoteName);
    }

    public DebeziumCdcJobResponse syncDeploymentStatus(Long id) {
        DebeziumCdcJob job = getRequired(id);
        List<DebeziumConnector> connectors = debeziumConnectorService.listCurrentTenantConnectors();
        RemoteConnectorScan scan = scanRemoteConnectors(connectors);
        syncDeploymentStatus(job, connectors, scan);
        return getResponse(id);
    }

    public List<DebeziumCdcJobResponse> syncAllDeploymentStatus() {
        List<DebeziumCdcJob> jobs = buildTenantJobQuery().list();
        List<DebeziumConnector> connectors = debeziumConnectorService.listCurrentTenantConnectors();
        RemoteConnectorScan scan = scanRemoteConnectors(connectors);
        for (DebeziumCdcJob job : jobs) {
            syncDeploymentStatus(job, connectors, scan);
        }
        Map<Long, List<DebeziumCdcJobResponse.DebeziumDeployment>> deploymentsByJobId = loadDeployments(jobs);
        return jobs.stream()
                .map(job -> toResponse(job, deploymentsByJobId))
                .toList();
    }

    public DebeziumCdcJobResponse.CdcCheckResult checkSourceTableCdc(Long id) {
        DebeziumCdcJob job = getRequired(id);
        DebeziumCdcSourceTableCheckService.CheckResult result = cdcSourceTableCheckService.check(job.getConnectorClass(), job.getConfig());
        job.setCdcStatus(result.status());
        try {
            job.setCdcDetail(objectMapper.writeValueAsString(result.detail()));
        } catch (JsonProcessingException e) {
            job.setCdcDetail("[{\"error\":\"CDC 检测详情序列化失败\"}]");
            job.setCdcStatus("error");
        }
        job.setCdcCheckedAt(LocalDateTime.now());
        updateById(job);
        return DebeziumCdcJobResponse.CdcCheckResult.builder()
                .jobId(job.getId())
                .jobName(job.getJobName())
                .cdcStatus(job.getCdcStatus())
                .detail(result.detail())
                .checkedAt(job.getCdcCheckedAt())
                .build();
    }

    public List<DebeziumCdcJobResponse.CdcCheckResult> checkAllSourceTableCdc() {
        return buildTenantJobQuery().list().stream()
                .map(job -> checkSourceTableCdc(job.getId()))
                .toList();
    }

    private RemoteConnectorScan scanRemoteConnectors(List<DebeziumConnector> connectors) {
        Map<Long, List<DebeziumRemoteConnectorResponse>> remoteConnectorsByConnectorId = new java.util.HashMap<>();
        Map<Long, String> failedConnectorErrors = new java.util.HashMap<>();
        for (DebeziumConnector connector : connectors) {
            if (connector.getId() == null) {
                continue;
            }
            try {
                remoteConnectorsByConnectorId.put(connector.getId(), debeziumConnectorService.listRemoteConnectors(connector.getId()));
            } catch (Exception e) {
                log.warn("Failed to scan Debezium Connect remote connectors: connectorId={}", connector.getId(), e);
                failedConnectorErrors.put(connector.getId(), e.getMessage());
            }
        }
        return new RemoteConnectorScan(remoteConnectorsByConnectorId, failedConnectorErrors);
    }

    private void syncDeploymentStatus(DebeziumCdcJob job, List<DebeziumConnector> connectors, RemoteConnectorScan scan) {
        Set<Long> checkedConnectorIds = new HashSet<>();
        Set<Long> foundConnectorIds = new HashSet<>();
        for (DebeziumConnector connector : connectors) {
            if (connector.getId() == null) {
                continue;
            }
            if (scan.failedConnectorErrors().containsKey(connector.getId())) {
                markDeploymentSyncFailed(job, connector, scan.failedConnectorErrors().get(connector.getId()));
                continue;
            }
            List<DebeziumRemoteConnectorResponse> remoteConnectors = scan.remoteConnectorsByConnectorId().getOrDefault(connector.getId(), List.of());
            checkedConnectorIds.add(connector.getId());
            remoteConnectors.stream()
                    .filter(remote -> job.getJobName().equals(remote.getName()))
                    .findFirst()
                    .ifPresent(remote -> {
                        foundConnectorIds.add(connector.getId());
                        upsertDeployment(job, connector, deploymentStatusFromRemote(remote), remote.getState(), remoteError(remote), false);
                    });
        }
        checkedConnectorIds.removeAll(foundConnectorIds);
        markMissingDeploymentsUninstalled(job, checkedConnectorIds);
    }

    private record RemoteConnectorScan(
            Map<Long, List<DebeziumRemoteConnectorResponse>> remoteConnectorsByConnectorId,
            Map<Long, String> failedConnectorErrors) {
    }

    private com.baomidou.mybatisplus.extension.conditions.query.LambdaQueryChainWrapper<DebeziumCdcJob> buildTenantJobQuery() {
        return lambdaQuery()
                .eq(DebeziumCdcJob::getTenantId, tenantAccessService.requireCurrentTenantId())
                .orderByDesc(DebeziumCdcJob::getId);
    }

    private DebeziumCdcJobResponse toResponse(DebeziumCdcJob job) {
        return toResponse(job, Map.of());
    }

    private DebeziumCdcJobResponse toResponse(DebeziumCdcJob job, Map<Long, List<DebeziumCdcJobResponse.DebeziumDeployment>> deploymentsByJobId) {
        DebeziumCdcJobResponse response = DebeziumCdcJobResponse.from(job);
        response.setCdcDetail(parseCdcDetail(job.getCdcDetail()));
        response.setDeployments(deploymentsByJobId.getOrDefault(job.getId(), List.of()));
        return response;
    }

    private Object parseCdcDetail(String cdcDetail) {
        if (!StringUtils.hasText(cdcDetail)) {
            return null;
        }
        try {
            return objectMapper.readValue(cdcDetail, Object.class);
        } catch (JsonProcessingException e) {
            return List.of(Map.of("error", "CDC 检测详情解析失败"));
        }
    }

    private Map<Long, List<DebeziumCdcJobResponse.DebeziumDeployment>> loadDeployments(List<DebeziumCdcJob> jobs) {
        if (jobs == null || jobs.isEmpty()) {
            return Map.of();
        }
        Set<Long> jobIds = jobs.stream()
                .map(DebeziumCdcJob::getId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
        if (jobIds.isEmpty()) {
            return Map.of();
        }
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        List<DebeziumCdcJobDeployment> deployments = deploymentMapper.selectList(new LambdaQueryWrapper<DebeziumCdcJobDeployment>()
                .eq(DebeziumCdcJobDeployment::getTenantId, tenantId)
                .in(DebeziumCdcJobDeployment::getJobId, jobIds)
                .orderByDesc(DebeziumCdcJobDeployment::getUpdatedAt));
        if (deployments.isEmpty()) {
            return Map.of();
        }
        Set<Long> connectorIds = deployments.stream()
                .map(DebeziumCdcJobDeployment::getConnectorId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
        Map<Long, DebeziumConnector> connectorsById = connectorIds.isEmpty()
                ? Collections.emptyMap()
                : debeziumConnectorService.listByIds(connectorIds).stream()
                        .collect(Collectors.toMap(DebeziumConnector::getId, connector -> connector, (left, right) -> left));
        return deployments.stream()
                .map(deployment -> toDeploymentResponse(deployment, connectorsById.get(deployment.getConnectorId())))
                .collect(Collectors.groupingBy(DebeziumCdcJobResponse.DebeziumDeployment::getJobId));
    }

    private boolean hasActiveDeployment(Long jobId, Long connectorId) {
        Long count = deploymentMapper.selectCount(new LambdaQueryWrapper<DebeziumCdcJobDeployment>()
                .eq(DebeziumCdcJobDeployment::getTenantId, tenantAccessService.requireCurrentTenantId())
                .eq(DebeziumCdcJobDeployment::getJobId, jobId)
                .eq(DebeziumCdcJobDeployment::getConnectorId, connectorId)
                .eq(DebeziumCdcJobDeployment::getDeploymentStatus, "DEPLOYED"));
        return count != null && count > 0;
    }

    private DebeziumCdcJobResponse.DebeziumDeployment toDeploymentResponse(DebeziumCdcJobDeployment deployment, DebeziumConnector connector) {
        return DebeziumCdcJobResponse.DebeziumDeployment.builder()
                .id(deployment.getId())
                .jobId(deployment.getJobId())
                .connectorId(deployment.getConnectorId())
                .connectorName(connector == null ? null : connector.getConnectorName())
                .connectUrl(connector == null ? null : connector.getConnectUrl())
                .remoteName(deployment.getRemoteName())
                .deploymentStatus(deployment.getDeploymentStatus())
                .remoteState(deployment.getRemoteState())
                .lastError(deployment.getLastError())
                .deployedAt(deployment.getDeployedAt())
                .updatedAt(deployment.getUpdatedAt())
                .build();
    }

    private void upsertDeployment(DebeziumCdcJob job, DebeziumConnector connector, String deploymentStatus, String remoteState, String lastError, boolean refreshDeployedAt) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        DebeziumCdcJobDeployment deployment = deploymentMapper.selectOne(new LambdaQueryWrapper<DebeziumCdcJobDeployment>()
                .eq(DebeziumCdcJobDeployment::getTenantId, tenantId)
                .eq(DebeziumCdcJobDeployment::getJobId, job.getId())
                .eq(DebeziumCdcJobDeployment::getConnectorId, connector.getId())
                .last("LIMIT 1"));
        if (deployment == null) {
            deployment = new DebeziumCdcJobDeployment();
            deployment.setJobId(job.getId());
            deployment.setConnectorId(connector.getId());
            deployment.setRemoteName(job.getJobName());
            deployment.setTenantId(tenantId);
            if (refreshDeployedAt) {
                deployment.setDeployedAt(LocalDateTime.now());
            }
            deployment.setDeploymentStatus(deploymentStatus);
            deployment.setRemoteState(remoteState);
            deployment.setLastError(lastError);
            deploymentMapper.insert(deployment);
            return;
        }
        deployment.setRemoteName(job.getJobName());
        deployment.setDeploymentStatus(deploymentStatus);
        deployment.setRemoteState(remoteState);
        deployment.setLastError(lastError);
        if (refreshDeployedAt) {
            deployment.setDeployedAt(LocalDateTime.now());
        }
        deploymentMapper.updateById(deployment);
    }

    private void markMissingDeploymentsUninstalled(DebeziumCdcJob job, Set<Long> checkedMissingConnectorIds) {
        if (checkedMissingConnectorIds == null || checkedMissingConnectorIds.isEmpty()) {
            return;
        }
        List<DebeziumCdcJobDeployment> deployments = deploymentMapper.selectList(new LambdaQueryWrapper<DebeziumCdcJobDeployment>()
                .eq(DebeziumCdcJobDeployment::getTenantId, tenantAccessService.requireCurrentTenantId())
                .eq(DebeziumCdcJobDeployment::getJobId, job.getId())
                .in(DebeziumCdcJobDeployment::getConnectorId, checkedMissingConnectorIds));
        for (DebeziumCdcJobDeployment deployment : deployments) {
            deployment.setDeploymentStatus("UNINSTALLED");
            deployment.setRemoteState("DESTROYED");
            deployment.setLastError(null);
            deploymentMapper.updateById(deployment);
        }
    }

    private void markDeploymentSyncFailed(DebeziumCdcJob job, DebeziumConnector connector, String message) {
        DebeziumCdcJobDeployment deployment = deploymentMapper.selectOne(new LambdaQueryWrapper<DebeziumCdcJobDeployment>()
                .eq(DebeziumCdcJobDeployment::getTenantId, tenantAccessService.requireCurrentTenantId())
                .eq(DebeziumCdcJobDeployment::getJobId, job.getId())
                .eq(DebeziumCdcJobDeployment::getConnectorId, connector.getId())
                .last("LIMIT 1"));
        if (deployment == null) {
            return;
        }
        deployment.setLastError("同步失败：" + (StringUtils.hasText(message) ? message : "无法读取 Debezium Connect"));
        deploymentMapper.updateById(deployment);
    }

    private String deploymentStatusFromRemote(DebeziumRemoteConnectorResponse remote) {
        List<DebeziumRemoteConnectorResponse.Task> tasks = remote.getTasks() == null ? List.of() : remote.getTasks();
        if ("FAILED".equalsIgnoreCase(remote.getState()) || tasks.stream().anyMatch(task -> "FAILED".equalsIgnoreCase(task.getState()))) {
            return "FAILED";
        }
        return "DEPLOYED";
    }

    private String remoteError(DebeziumRemoteConnectorResponse remote) {
        List<DebeziumRemoteConnectorResponse.Task> tasks = remote.getTasks() == null ? List.of() : remote.getTasks();
        return tasks.stream()
                .map(DebeziumRemoteConnectorResponse.Task::getTrace)
                .filter(StringUtils::hasText)
                .findFirst()
                .orElse(null);
    }

    private void validateJob(DebeziumCdcJob job, Long currentId) {
        if (!StringUtils.hasText(job.getJobName())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "CDC 作业名称不能为空");
        }
        if (!StringUtils.hasText(job.getConnectorClass())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "连接器类型不能为空");
        }
        validateJsonObject(job.getConfig());
        Long duplicateCount = lambdaQuery()
                .eq(DebeziumCdcJob::getTenantId, tenantAccessService.requireCurrentTenantId())
                .eq(DebeziumCdcJob::getJobName, job.getJobName())
                .ne(currentId != null, DebeziumCdcJob::getId, currentId)
                .count();
        if (duplicateCount > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "CDC 作业名称已存在");
        }
    }

    String normalizeConfig(DebeziumCdcJob job) {
        try {
            ObjectNode config = connectorConfigObjectNode(readObjectNode(job.getConfig()));
            config.remove("name");
            config.put("connector.class", job.getConnectorClass());
            return objectMapper.writerWithDefaultPrettyPrinter().writeValueAsString(config);
        } catch (JsonProcessingException e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "CDC 作业配置不是合法 JSON 对象");
        }
    }

    String normalizeStatus(String status) {
        return StringUtils.hasText(status) ? status : ResourceStatus.ACTIVE.value();
    }

    private void validateJsonObject(String config) {
        try {
            readObjectNode(config);
        } catch (JsonProcessingException e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "CDC 作业配置不是合法 JSON 对象");
        }
    }

    private ObjectNode readObjectNode(String config) throws JsonProcessingException {
        JsonNode node = objectMapper.readTree(config);
        if (!(node instanceof ObjectNode objectNode)) {
            throw new JsonProcessingException("Config is not object") {
            };
        }
        return objectNode;
    }

    private ObjectNode connectorConfigObjectNode(ObjectNode root) {
        JsonNode nested = root.get("config");
        if (nested instanceof ObjectNode objectNode) {
            return objectNode.deepCopy();
        }
        return root;
    }

    private boolean putJobConfig(DebeziumConnector connector, DebeziumCdcJob job) {
        try {
            HttpRequest request = HttpRequest.newBuilder()
                    .uri(resolveJobUri(connector, job, "/config"))
                    .timeout(CONNECT_TIMEOUT)
                    .header("Content-Type", "application/json")
                    .PUT(HttpRequest.BodyPublishers.ofString(normalizeConfig(job)))
                    .build();
            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() >= 200 && response.statusCode() < 300) {
                return true;
            }
            log.warn("Failed to deploy Debezium CDC job: jobName={}, connectorId={}, status={}, body={}",
                    job.getJobName(), connector.getId(), response.statusCode(), response.body());
            return false;
        } catch (Exception e) {
            log.warn("Failed to deploy Debezium CDC job: jobName={}, connectorId={}",
                    job.getJobName(), connector.getId(), e);
            return false;
        }
    }

    URI resolveJobUri(DebeziumConnector connector, DebeziumCdcJob job, String suffix) {
        String encodedJobName = URLEncoder.encode(job.getJobName(), StandardCharsets.UTF_8)
                .replace("+", "%20");
        return debeziumConnectorService.resolveConnectUri(connector, "/connectors/" + encodedJobName + suffix);
    }

}
