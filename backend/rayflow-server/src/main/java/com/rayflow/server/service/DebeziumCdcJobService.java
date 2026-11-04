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
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.enums.ResourceStatus;
import com.rayflow.server.model.response.resource.DebeziumCdcJobResponse;
import com.rayflow.server.model.response.resource.DebeziumRemoteConnectorResponse;
import com.rayflow.server.model.response.resource.BatchOperationResponse;
import com.rayflow.server.model.vo.SortRequestParams;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.kafka.clients.admin.AdminClient;
import org.apache.kafka.clients.admin.DeleteTopicsResult;
import org.apache.kafka.clients.consumer.ConsumerConfig;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.consumer.KafkaConsumer;
import org.apache.kafka.clients.producer.KafkaProducer;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.apache.kafka.common.PartitionInfo;
import org.apache.kafka.common.TopicPartition;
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
import java.util.HashMap;
import java.time.LocalDateTime;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Properties;
import java.util.Set;
import java.util.stream.Collectors;

@Slf4j
@Service
@RequiredArgsConstructor
public class DebeziumCdcJobService extends ServiceImpl<DebeziumCdcJobMapper, DebeziumCdcJob> {

    private static final int BATCH_SIZE = 100;

    private static final Duration CONNECT_TIMEOUT = Duration.ofSeconds(8);
    private static final Set<String> JOB_SORT_FIELDS = Set.of("jobName", "updatedAt", "id");

    private final TenantAccessService tenantAccessService;
    private final DebeziumConnectorService debeziumConnectorService;
    private final DebeziumCdcJobDeploymentMapper deploymentMapper;
    private final UserService userService;
    private final ObjectMapper objectMapper;
    private final DebeziumCdcSourceTableCheckService cdcSourceTableCheckService;
    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(3))
            .build();

    public List<DebeziumCdcJobResponse> listCurrentTenantJobs(
            String keyword,
            String status,
            Long connectorId,
            String deploymentStatus,
            String sort,
            String order) {
        List<DebeziumCdcJob> jobs = list(buildTenantJobQuery(
                keyword, status, connectorId, deploymentStatus, sort, order));
        Map<Long, List<DebeziumCdcJobResponse.DebeziumDeployment>> deploymentsByJobId = loadDeployments(jobs);
        Map<Long, String> userNames = loadUserDisplayNames(jobs);
        return jobs.stream()
                .map(job -> toResponse(job, deploymentsByJobId, userNames))
                .toList();
    }

    public IPage<DebeziumCdcJobResponse> pageCurrentTenantJobs(Page<DebeziumCdcJob> page, String keyword, String status, Long connectorId, String deploymentStatus, String sort, String order) {
        IPage<DebeziumCdcJob> jobs = page(page, buildTenantJobQuery(keyword, status, connectorId, deploymentStatus, sort, order));
        Map<Long, List<DebeziumCdcJobResponse.DebeziumDeployment>> deploymentsByJobId = loadDeployments(jobs.getRecords());
        Map<Long, String> userNames = loadUserDisplayNames(jobs.getRecords());
        return jobs.convert(job -> toResponse(job, deploymentsByJobId, userNames));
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
        return toResponse(job, loadDeployments(List.of(job)), loadUserDisplayNames(List.of(job)));
    }

    public void createJob(DebeziumCdcJob job) {
        validateJob(job, null);
        job.setTenantId(tenantAccessService.requireCurrentTenantId());
        job.setConfig(normalizeConfig(job));
        job.setStatus(normalizeStatus(job.getStatus()));
        Long currentUserId = tenantAccessService.requireCurrentUser().getId();
        job.setCreatedBy(currentUserId);
        job.setUpdatedBy(currentUserId);
        save(job);
    }

    public void updateJob(Long id, DebeziumCdcJob job) {
        DebeziumCdcJob existing = getRequired(id);
        validateJob(job, id);
        job.setId(existing.getId());
        job.setTenantId(existing.getTenantId());
        job.setCreatedBy(existing.getCreatedBy());
        job.setUpdatedBy(tenantAccessService.requireCurrentUser().getId());
        job.setConfig(normalizeConfig(job));
        job.setStatus(normalizeStatus(job.getStatus()));
        updateById(job);
    }

    public void deleteJob(Long id) {
        DebeziumCdcJob job = getRequired(id);
        assertNoManagedDeployments(job.getId(), job.getTenantId());
        removeById(job.getId());
    }

    void assertNoManagedDeployments(Long jobId, Long tenantId) {
        Long deploymentCount = deploymentMapper.selectCount(new LambdaQueryWrapper<DebeziumCdcJobDeployment>()
                .eq(DebeziumCdcJobDeployment::getTenantId, tenantId)
                .eq(DebeziumCdcJobDeployment::getJobId, jobId)
                .and(query -> query.isNull(DebeziumCdcJobDeployment::getDeploymentStatus)
                        .or()
                        .ne(DebeziumCdcJobDeployment::getDeploymentStatus, "UNINSTALLED")));
        if (deploymentCount != null && deploymentCount > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "该 CDC 作业仍有关联的部署记录，请先卸载或同步确认所有连接器部署已卸载后再删除");
        }
    }

    public boolean deployJob(Long id, Long connectorId) {
        return deployJob(id, connectorId, null);
    }

    public boolean deployJob(Long id, Long connectorId, String snapshotMode) {
        DebeziumCdcJob job = getRequired(id);
        if (ResourceStatus.INACTIVE.value().equals(job.getStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "CDC 作业已停用，不能部署");
        }
        DebeziumConnector connector = debeziumConnectorService.getRequired(connectorId);
        if (hasActiveDeployment(job.getId(), connector.getId())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "CDC 作业已部署到该连接器服务，请先卸载后再重新部署");
        }
        boolean ok = putJobConfig(connector, job, snapshotMode);
        upsertDeployment(job, connector, ok ? "DEPLOYED" : "FAILED", null, ok ? null : "部署到 Debezium Connect 失败", ok);
        return ok;
    }

    public Map<String, Object> resetJobDeployment(Long id, Long connectorId, String offsetStorageTopic) {
        DebeziumCdcJob job = getRequired(id);
        DebeziumConnector connector = debeziumConnectorService.getRequired(connectorId);
        String resolvedOffsetStorageTopic = StringUtils.hasText(offsetStorageTopic)
                ? offsetStorageTopic.trim()
                : connector.getOffsetStorageTopic();
        if (!StringUtils.hasText(resolvedOffsetStorageTopic)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Debezium 连接器未配置 offset storage topic，无法重置 offset");
        }
        ObjectNode config = readNormalizedConfig(job);
        String kafkaServers = firstText(config,
                "schema.history.internal.kafka.bootstrap.servers",
                "database.history.kafka.bootstrap.servers",
                "bootstrap.servers");
        if (!StringUtils.hasText(kafkaServers)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "部署配置中缺少 schema history Kafka bootstrap servers");
        }

        List<String> steps = new ArrayList<>();
        try {
            debeziumConnectorService.deleteRemoteConnector(connector.getId(), job.getJobName());
            steps.add("connector 已从 Debezium Connect 删除");
        } catch (Exception e) {
            steps.add("connector 不存在或删除失败：" + e.getMessage());
        }

        steps.add(clearConnectorOffsets(kafkaServers, resolvedOffsetStorageTopic.trim(), job.getJobName()));

        String historyTopic = firstText(config,
                "schema.history.internal.kafka.topic",
                "database.history.kafka.topic");
        if (StringUtils.hasText(historyTopic)) {
            steps.add(deleteKafkaTopic(kafkaServers, historyTopic));
        } else {
            steps.add("未配置 schema history topic，已跳过删除");
        }

        DebeziumCdcJobDeployment deployment = deploymentMapper.selectOne(new LambdaQueryWrapper<DebeziumCdcJobDeployment>()
                .eq(DebeziumCdcJobDeployment::getTenantId, tenantAccessService.requireCurrentTenantId())
                .eq(DebeziumCdcJobDeployment::getJobId, job.getId())
                .eq(DebeziumCdcJobDeployment::getConnectorId, connector.getId())
                .last("LIMIT 1"));
        if (deployment != null) {
            deployment.setDeploymentStatus("UNINSTALLED");
            deployment.setRemoteState("DESTROYED");
            deployment.setLastError(null);
            deploymentMapper.updateById(deployment);
        }

        return Map.of("steps", steps);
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

    public BatchOperationResponse syncAllDeploymentStatus() {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        List<DebeziumConnector> connectors = debeziumConnectorService.listCurrentTenantConnectors();
        RemoteConnectorScan scan = scanRemoteConnectors(connectors);
        BatchOperationAccumulator result = new BatchOperationAccumulator();
        long lastId = 0;
        while (true) {
            List<DebeziumCdcJob> jobs = baseMapper.selectList(new LambdaQueryWrapper<DebeziumCdcJob>()
                    .select(DebeziumCdcJob::getId, DebeziumCdcJob::getJobName)
                    .eq(DebeziumCdcJob::getTenantId, tenantId)
                    .gt(DebeziumCdcJob::getId, lastId)
                    .orderByAsc(DebeziumCdcJob::getId)
                    .last("LIMIT " + BATCH_SIZE));
            if (jobs.isEmpty()) {
                break;
            }
            for (DebeziumCdcJob job : jobs) {
                try {
                    syncDeploymentStatus(job, connectors, scan);
                    result.recordSuccess();
                } catch (Exception e) {
                    log.warn("Failed to sync Debezium deployment status in batch: jobId={}", job.getId(), e);
                    result.recordFailure(job.getId(), job.getJobName(), e.getMessage());
                }
            }
            lastId = jobs.get(jobs.size() - 1).getId();
        }
        return result.toResponse();
    }

    public DebeziumCdcJobResponse.CdcCheckResult checkSourceTableCdc(Long id) {
        DebeziumCdcJob job = getRequired(id);
        return checkSourceTableCdc(job);
    }

    private DebeziumCdcJobResponse.CdcCheckResult checkSourceTableCdc(DebeziumCdcJob job) {
        DebeziumCdcSourceTableCheckService.CheckResult result = cdcSourceTableCheckService.check(job.getConnectorClass(), job.getConfig());
        job.setCdcStatus(result.status());
        try {
            job.setCdcDetail(objectMapper.writeValueAsString(result.detail()));
        } catch (JsonProcessingException e) {
            job.setCdcDetail("[{\"error\":\"CDC 检测详情序列化失败\"}]");
            job.setCdcStatus("error");
        }
        job.setCdcCheckedAt(LocalDateTime.now());
        lambdaUpdate()
                .eq(DebeziumCdcJob::getId, job.getId())
                .eq(DebeziumCdcJob::getTenantId, tenantAccessService.requireCurrentTenantId())
                .set(DebeziumCdcJob::getCdcStatus, job.getCdcStatus())
                .set(DebeziumCdcJob::getCdcDetail, job.getCdcDetail())
                .set(DebeziumCdcJob::getCdcCheckedAt, job.getCdcCheckedAt())
                .update();
        return DebeziumCdcJobResponse.CdcCheckResult.builder()
                .jobId(job.getId())
                .jobName(job.getJobName())
                .cdcStatus(job.getCdcStatus())
                .detail(result.detail())
                .checkedAt(job.getCdcCheckedAt())
                .build();
    }

    public BatchOperationResponse checkAllSourceTableCdc() {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        BatchOperationAccumulator result = new BatchOperationAccumulator();
        long lastId = 0;
        while (true) {
            List<DebeziumCdcJob> jobs = baseMapper.selectList(new LambdaQueryWrapper<DebeziumCdcJob>()
                    .select(DebeziumCdcJob::getId, DebeziumCdcJob::getJobName,
                            DebeziumCdcJob::getConnectorClass, DebeziumCdcJob::getConfig)
                    .eq(DebeziumCdcJob::getTenantId, tenantId)
                    .gt(DebeziumCdcJob::getId, lastId)
                    .orderByAsc(DebeziumCdcJob::getId)
                    .last("LIMIT " + BATCH_SIZE));
            if (jobs.isEmpty()) {
                break;
            }
            for (DebeziumCdcJob job : jobs) {
                try {
                    checkSourceTableCdc(job);
                    result.recordSuccess();
                } catch (Exception e) {
                    log.warn("Failed to check Debezium source CDC in batch: jobId={}", job.getId(), e);
                    result.recordFailure(job.getId(), job.getJobName(), e.getMessage());
                }
            }
            lastId = jobs.get(jobs.size() - 1).getId();
        }
        return result.toResponse();
    }


    private RemoteConnectorScan scanRemoteConnectors(List<DebeziumConnector> connectors) {
        Map<Long, List<DebeziumRemoteConnectorResponse>> remoteConnectorsByConnectorId = new java.util.HashMap<>();
        Map<Long, String> failedConnectorErrors = new java.util.HashMap<>();
        for (DebeziumConnector connector : connectors) {
            if (connector.getId() == null) {
                continue;
            }
            try {
                remoteConnectorsByConnectorId.put(connector.getId(), debeziumConnectorService.listRemoteConnectorStatuses(connector));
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

    private LambdaQueryWrapper<DebeziumCdcJob> buildTenantJobQuery(String keyword, String status, Long connectorId, String deploymentStatus, String sort, String order) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        String trimmedKeyword = StringUtils.hasText(keyword) ? keyword.trim() : null;
        String normalizedStatus = normalizeFilter(status, Set.of("ACTIVE", "INACTIVE"));
        String normalizedDeploymentStatus = normalizeFilter(deploymentStatus, Set.of("DEPLOYED", "FAILED", "UNINSTALLED", "NONE"));
        SortRequestParams sorting = SortRequestParams.of(sort, order, "jobName", JOB_SORT_FIELDS);
        boolean ascending = sorting.isAscending();
        LambdaQueryWrapper<DebeziumCdcJob> query = new LambdaQueryWrapper<DebeziumCdcJob>()
                .eq(DebeziumCdcJob::getTenantId, tenantId);
        if (StringUtils.hasText(trimmedKeyword)) {
            query.and(wrapper -> wrapper
                    .like(DebeziumCdcJob::getJobName, trimmedKeyword)
                    .or()
                    .like(DebeziumCdcJob::getConnectorClass, trimmedKeyword)
                    .or()
                    .like(DebeziumCdcJob::getStatus, trimmedKeyword)
                    .or()
                    .like(DebeziumCdcJob::getDescription, trimmedKeyword));
        }
        if (StringUtils.hasText(normalizedStatus)) {
            query.eq(DebeziumCdcJob::getStatus, normalizedStatus);
        }
        applyDeploymentStatusFilter(query, tenantId, connectorId, normalizedDeploymentStatus);
        query.orderByAsc(sorting.isSort("jobName") && ascending, DebeziumCdcJob::getJobName)
                .orderByDesc(sorting.isSort("jobName") && !ascending, DebeziumCdcJob::getJobName)
                .orderByAsc(sorting.isSort("updatedAt") && ascending, DebeziumCdcJob::getUpdatedAt)
                .orderByDesc(sorting.isSort("updatedAt") && !ascending, DebeziumCdcJob::getUpdatedAt)
                .orderByAsc(sorting.isSort("id") && ascending, DebeziumCdcJob::getId)
                .orderByDesc(sorting.isSort("id") && !ascending, DebeziumCdcJob::getId)
                .orderByDesc(DebeziumCdcJob::getId);
        return query;
    }

    private void applyDeploymentStatusFilter(
            LambdaQueryWrapper<DebeziumCdcJob> query,
            Long tenantId,
            Long connectorId,
            String deploymentStatus) {
        if (!StringUtils.hasText(deploymentStatus)) {
            return;
        }
        if (connectorId == null) {
            query.eq(DebeziumCdcJob::getId, -1L);
            return;
        }
        Set<Long> deploymentJobIds = deploymentJobIdsForConnector(tenantId, connectorId, "NONE".equals(deploymentStatus) ? null : deploymentStatus);
        if ("NONE".equals(deploymentStatus)) {
            query.notIn(!deploymentJobIds.isEmpty(), DebeziumCdcJob::getId, deploymentJobIds);
            return;
        }
        if (deploymentJobIds.isEmpty()) {
            query.eq(DebeziumCdcJob::getId, -1L);
            return;
        }
        query.in(DebeziumCdcJob::getId, deploymentJobIds);
    }

    private Set<Long> deploymentJobIdsForConnector(Long tenantId, Long connectorId, String deploymentStatus) {
        LambdaQueryWrapper<DebeziumCdcJobDeployment> wrapper = new LambdaQueryWrapper<DebeziumCdcJobDeployment>()
                .eq(DebeziumCdcJobDeployment::getTenantId, tenantId)
                .eq(DebeziumCdcJobDeployment::getConnectorId, connectorId)
                .select(DebeziumCdcJobDeployment::getJobId);
        if (StringUtils.hasText(deploymentStatus)) {
            wrapper.eq(DebeziumCdcJobDeployment::getDeploymentStatus, deploymentStatus);
        }
        return deploymentMapper.selectList(wrapper).stream()
                .map(DebeziumCdcJobDeployment::getJobId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
    }

    private String normalizeFilter(String value, Set<String> allowedValues) {
        if (!StringUtils.hasText(value)) {
            return null;
        }
        String normalized = value.trim().toUpperCase();
        return allowedValues.contains(normalized) ? normalized : null;
    }

    private DebeziumCdcJobResponse toResponse(DebeziumCdcJob job) {
        return toResponse(job, Map.of(), Map.of());
    }

    private DebeziumCdcJobResponse toResponse(
            DebeziumCdcJob job,
            Map<Long, List<DebeziumCdcJobResponse.DebeziumDeployment>> deploymentsByJobId,
            Map<Long, String> userNames) {
        DebeziumCdcJobResponse response = DebeziumCdcJobResponse.from(job);
        response.setCdcDetail(parseCdcDetail(job.getCdcDetail()));
        response.setDeployments(deploymentsByJobId.getOrDefault(job.getId(), List.of()));
        response.setCreatorName(job.getCreatedBy() == null ? null : userNames.get(job.getCreatedBy()));
        response.setUpdaterName(job.getUpdatedBy() == null ? null : userNames.get(job.getUpdatedBy()));
        return response;
    }

    private Map<Long, String> loadUserDisplayNames(List<DebeziumCdcJob> jobs) {
        Set<Long> userIds = new HashSet<>();
        for (DebeziumCdcJob job : jobs) {
            if (job.getCreatedBy() != null) userIds.add(job.getCreatedBy());
            if (job.getUpdatedBy() != null) userIds.add(job.getUpdatedBy());
        }
        if (userIds.isEmpty()) return Map.of();
        return userService.listByIds(userIds).stream()
                .collect(Collectors.toMap(User::getId, DebeziumCdcJobService::displayName, (left, right) -> left));
    }

    private static String displayName(User user) {
        return StringUtils.hasText(user.getNickname()) ? user.getNickname() : user.getUsername();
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
        return normalizeConfig(job, null);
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
        return putJobConfig(connector, job, null);
    }

    private boolean putJobConfig(DebeziumConnector connector, DebeziumCdcJob job, String snapshotMode) {
        try {
            String config = normalizeConfig(job, snapshotMode);
            HttpRequest request = HttpRequest.newBuilder()
                    .uri(resolveJobUri(connector, job, "/config"))
                    .timeout(CONNECT_TIMEOUT)
                    .header("Content-Type", "application/json")
                    .PUT(HttpRequest.BodyPublishers.ofString(config))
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

    String normalizeConfig(DebeziumCdcJob job, String snapshotMode) {
        try {
            ObjectNode config = readNormalizedConfig(job);
            if (StringUtils.hasText(snapshotMode)) {
                config.put("snapshot.mode", snapshotMode.trim());
            }
            return objectMapper.writerWithDefaultPrettyPrinter().writeValueAsString(config);
        } catch (JsonProcessingException e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "CDC 作业配置不是合法 JSON 对象");
        }
    }

    private ObjectNode readNormalizedConfig(DebeziumCdcJob job) {
        try {
            ObjectNode config = connectorConfigObjectNode(readObjectNode(job.getConfig()));
            config.remove("name");
            config.put("connector.class", job.getConnectorClass());
            return config;
        } catch (JsonProcessingException e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "CDC 作业配置不是合法 JSON 对象");
        }
    }

    private String firstText(ObjectNode config, String... keys) {
        for (String key : keys) {
            JsonNode node = config.get(key);
            if (node != null && StringUtils.hasText(node.asText())) {
                return node.asText();
            }
        }
        return null;
    }

    private String clearConnectorOffsets(String kafkaServers, String offsetStorageTopic, String connectorName) {
        Map<byte[], Integer> keysByPartition = new HashMap<>();
        Properties consumerProperties = kafkaProperties(kafkaServers);
        consumerProperties.put(ConsumerConfig.GROUP_ID_CONFIG, "rayflow-reset-" + connectorName + "-" + System.currentTimeMillis());
        consumerProperties.put(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest");
        consumerProperties.put(ConsumerConfig.ENABLE_AUTO_COMMIT_CONFIG, "false");
        consumerProperties.put(ConsumerConfig.KEY_DESERIALIZER_CLASS_CONFIG, "org.apache.kafka.common.serialization.ByteArrayDeserializer");
        consumerProperties.put(ConsumerConfig.VALUE_DESERIALIZER_CLASS_CONFIG, "org.apache.kafka.common.serialization.ByteArrayDeserializer");
        try (KafkaConsumer<byte[], byte[]> consumer = new KafkaConsumer<>(consumerProperties)) {
            List<PartitionInfo> partitionInfos = consumer.partitionsFor(offsetStorageTopic, Duration.ofSeconds(5));
            if (partitionInfos == null || partitionInfos.isEmpty()) {
                return "offset topic [" + offsetStorageTopic + "] 不存在或没有 partition";
            }
            List<TopicPartition> partitions = partitionInfos.stream()
                    .map(partition -> new TopicPartition(offsetStorageTopic, partition.partition()))
                    .toList();
            consumer.assign(partitions);
            consumer.seekToBeginning(partitions);
            long emptyPolls = 0;
            while (emptyPolls < 2) {
                var records = consumer.poll(Duration.ofSeconds(2));
                if (records.isEmpty()) {
                    emptyPolls++;
                    continue;
                }
                emptyPolls = 0;
                for (ConsumerRecord<byte[], byte[]> record : records) {
                    byte[] key = record.key();
                    if (key != null && new String(key, StandardCharsets.UTF_8).contains(connectorName) && record.value() != null) {
                        keysByPartition.put(key, record.partition());
                    }
                }
            }
        } catch (Exception e) {
            return "offset 清除失败：" + e.getMessage();
        }

        if (keysByPartition.isEmpty()) {
            return "offset 未发现待清除 key";
        }
        Properties producerProperties = kafkaProperties(kafkaServers);
        producerProperties.put("key.serializer", "org.apache.kafka.common.serialization.ByteArraySerializer");
        producerProperties.put("value.serializer", "org.apache.kafka.common.serialization.ByteArraySerializer");
        try (KafkaProducer<byte[], byte[]> producer = new KafkaProducer<>(producerProperties)) {
            for (Map.Entry<byte[], Integer> entry : keysByPartition.entrySet()) {
                producer.send(new ProducerRecord<>(offsetStorageTopic, entry.getValue(), entry.getKey(), null));
            }
            producer.flush();
            return "offset 已清除 (" + keysByPartition.size() + " keys)";
        } catch (Exception e) {
            return "offset tombstone 写入失败：" + e.getMessage();
        }
    }

    private String deleteKafkaTopic(String kafkaServers, String topic) {
        try (AdminClient admin = AdminClient.create(kafkaProperties(kafkaServers))) {
            DeleteTopicsResult result = admin.deleteTopics(List.of(topic));
            result.all().get();
            return "schema history topic [" + topic + "] 已删除";
        } catch (Exception e) {
            return "schema history topic [" + topic + "] 删除失败：" + e.getMessage();
        }
    }

    private Properties kafkaProperties(String kafkaServers) {
        Properties properties = new Properties();
        properties.put("bootstrap.servers", kafkaServers);
        properties.put("request.timeout.ms", "5000");
        properties.put("default.api.timeout.ms", "10000");
        return properties;
    }

}
