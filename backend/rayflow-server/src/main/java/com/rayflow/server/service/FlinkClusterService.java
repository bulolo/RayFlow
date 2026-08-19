package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.mapper.FlinkClusterMapper;
import com.rayflow.server.mapper.FlinkJobMapper;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.enums.ResourceStatus;
import com.rayflow.server.model.response.flink.FlinkClusterResponse;
import com.rayflow.server.security.SecretCipher;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
import com.rayflow.server.model.response.flink.FlinkClusterCheckResponse;
import com.rayflow.server.model.response.flink.FlinkClusterOverviewResponse;
import com.rayflow.server.model.response.flink.FlinkRuntimeLogContentResponse;
import com.rayflow.server.model.response.flink.FlinkRuntimeLogsResponse;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.flink.client.FlinkRestClient;
import com.rayflow.flink.client.FlinkSqlGatewayClient;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.List;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Map;

/**
 * Flink 运行时服务
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class FlinkClusterService extends ServiceImpl<FlinkClusterMapper, FlinkCluster> {
    private static final String SCOPE_PLATFORM = "PLATFORM";
    private static final String SCOPE_TENANT = "TENANT";
    private static final int MAX_LOG_CONTENT_BYTES = 10 * 1024 * 1024;

    private final TenantAccessService tenantAccessService;
    private final SecretCipher secretCipher;
    private final FlinkJobMapper flinkJobMapper;
    private final K8sOperatorApplicationSubmitter k8sOperatorApplicationSubmitter;
    private final RayflowFlinkProperties flinkProperties;

    public List<FlinkCluster> listCurrentTenantClusters() {
        return buildAccessibleClusterQuery()
                .list();
    }

    public IPage<FlinkCluster> pageCurrentTenantClusters(Page<FlinkCluster> page) {
        return buildAccessibleClusterQuery()
                .page(page);
    }

    private com.baomidou.mybatisplus.extension.conditions.query.LambdaQueryChainWrapper<FlinkCluster> buildAccessibleClusterQuery() {
        return lambdaQuery()
                .and(wrapper -> wrapper
                        .eq(FlinkCluster::getTenantId, tenantAccessService.requireCurrentTenantId())
                        .or()
                        .eq(FlinkCluster::getClusterScope, SCOPE_PLATFORM))
                .orderByAsc(FlinkCluster::getClusterScope)
                .orderByDesc(FlinkCluster::getId);
    }

    public FlinkCluster getRequired(Long id) {
        FlinkCluster cluster = lambdaQuery()
                .eq(FlinkCluster::getId, id)
                .and(wrapper -> wrapper
                        .eq(FlinkCluster::getTenantId, tenantAccessService.requireCurrentTenantId())
                        .or()
                        .eq(FlinkCluster::getClusterScope, SCOPE_PLATFORM))
                .last("LIMIT 1")
                .one();
        if (cluster == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return cluster;
    }

    public FlinkCluster getRequiredForTenant(Long id, Long tenantId) {
        FlinkCluster cluster = lambdaQuery()
                .eq(FlinkCluster::getId, id)
                .and(wrapper -> wrapper
                        .eq(FlinkCluster::getTenantId, tenantId)
                        .or()
                        .eq(FlinkCluster::getClusterScope, SCOPE_PLATFORM))
                .last("LIMIT 1")
                .one();
        if (cluster == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return cluster;
    }

    public FlinkCluster getRequiredByName(String clusterName) {
        FlinkCluster cluster = lambdaQuery()
                .eq(FlinkCluster::getClusterName, clusterName)
                .eq(FlinkCluster::getTenantId, tenantAccessService.requireCurrentTenantId())
                .last("LIMIT 1")
                .one();
        if (cluster == null) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "未找到集群: " + clusterName);
        }
        return cluster;
    }

    public FlinkCluster getRequiredGlobalByName(String clusterName) {
        FlinkCluster cluster = lambdaQuery()
                .eq(FlinkCluster::getClusterName, clusterName)
                .eq(FlinkCluster::getClusterScope, SCOPE_PLATFORM)
                .orderByAsc(FlinkCluster::getId)
                .last("LIMIT 1")
                .one();
        if (cluster == null) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "未找到平台内置运行时: " + clusterName);
        }
        return cluster;
    }

    public void createCluster(FlinkCluster cluster) {
        FlinkClusterRuntimePolicy.normalizeRuntimeFields(cluster);
        FlinkClusterRuntimePolicy.validateRuntimeFields(cluster);
        encryptKubeConfig(cluster);
        cluster.setTenantId(tenantAccessService.requireCurrentTenantId());
        cluster.setClusterScope(SCOPE_TENANT);
        cluster.setGatewayStatus(FlinkClusterRuntimePolicy.resolveGatewayStatus(cluster.getGatewayAddress()));
        save(cluster);
    }

    public void updateCluster(Long id, FlinkCluster cluster) {
        FlinkCluster existing = getRequired(id);
        ensureTenantManaged(existing);
        cluster.setId(existing.getId());
        cluster.setTenantId(existing.getTenantId());
        cluster.setClusterScope(existing.getClusterScope());
        FlinkClusterRuntimePolicy.normalizeRuntimeFields(cluster);
        FlinkClusterRuntimePolicy.validateRuntimeFields(cluster);
        if (FlinkClusterResponse.SECRET_MASK.equals(cluster.getKubeConfigRef())) {
            cluster.setKubeConfigRef(existing.getKubeConfigRef());
        } else {
            encryptKubeConfig(cluster);
        }
        if (FlinkClusterRuntimePolicy.isKubernetesApplication(cluster)) {
            // K8s Application: no REST address to probe; track image changes instead
            cluster.setStatus(existing.getStatus());
            if (FlinkClusterRuntimePolicy.sameValue(existing.getImage(), cluster.getImage())) {
                // Image unchanged: keep existing version
                cluster.setFlinkVersion(existing.getFlinkVersion());
            } else {
                // Image changed: extract new version from the tag
                cluster.setFlinkVersion(FlinkClusterRuntimePolicy.extractVersionFromImage(cluster.getImage()));
            }
        } else if (!FlinkClusterRuntimePolicy.sameValue(existing.getAddress(), cluster.getAddress())) {
            cluster.setStatus(ResourceStatus.UNREACHABLE.value());
            cluster.setFlinkVersion(null);
        } else {
            cluster.setStatus(existing.getStatus());
            cluster.setFlinkVersion(existing.getFlinkVersion());
        }
        if (!FlinkClusterRuntimePolicy.sameValue(existing.getGatewayAddress(), cluster.getGatewayAddress())) {
            cluster.setGatewayStatus(FlinkClusterRuntimePolicy.resolveGatewayStatus(cluster.getGatewayAddress()));
        } else {
            cluster.setGatewayStatus(existing.getGatewayStatus());
        }
        updateById(cluster);
    }

    public void deleteCluster(Long id) {
        FlinkCluster cluster = getRequired(id);
        ensureTenantManaged(cluster);
        long jobCount = flinkJobMapper.selectCount(com.baomidou.mybatisplus.core.toolkit.Wrappers
                .lambdaQuery(FlinkJob.class)
                .eq(FlinkJob::getClusterId, cluster.getId())
                .eq(FlinkJob::getTenantId, tenantAccessService.requireCurrentTenantId()));
        if (jobCount > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "运行时已被作业引用，不能删除");
        }
        removeById(id);
    }

    /**
     * 检查集群连通性
     */
    public FlinkClusterCheckResponse checkCluster(Long id) {
        FlinkCluster cluster = getRequired(id);
        if (FlinkClusterRuntimePolicy.isKubernetesApplication(cluster)) {
            log.info("K8s Application cluster check: id={}, namespace={}", id, cluster.getNamespaceName());
            boolean k8sHealthy;
            String failureReason = null;
            try {
                k8sOperatorApplicationSubmitter.preflight(cluster);
                k8sHealthy = true;
            } catch (Exception e) {
                k8sHealthy = false;
                failureReason = e.getMessage();
                log.warn("Kubernetes preflight failed: clusterId={}, error={}", cluster.getId(), e.getMessage());
            }
            cluster.setStatus(k8sHealthy ? ResourceStatus.RUNNING.value() : ResourceStatus.UNREACHABLE.value());
            cluster.setGatewayStatus(ResourceStatus.NOT_CONFIGURED.value());
            updateById(cluster);
            return new FlinkClusterCheckResponse(
                    k8sHealthy,
                    cluster.getStatus(),
                    cluster.getGatewayStatus(),
                    cluster.getFlinkVersion(),
                    failureReason
            );
        }
        log.info("Cluster check: id={}, address={}", id, cluster.getAddress());
        boolean healthy;
        try {
            FlinkRestClient.ClusterProbeResult probeResult =
                    new FlinkRestClient(cluster.getAddress(), flinkProperties.restConnectTimeoutMs(), flinkProperties.restReadTimeoutMs()).probeCluster();
            healthy = probeResult.isHealthy();
            cluster.setFlinkVersion(probeResult.getFlinkVersion());
            if (healthy && !FlinkClusterRuntimePolicy.isSupportedFlinkVersion(probeResult.getFlinkVersion())) {
                healthy = false;
                log.warn(
                        "Unsupported Flink cluster version: id={}, address={}, version={}",
                        id,
                        cluster.getAddress(),
                        probeResult.getFlinkVersion()
                );
            }
        } catch (Exception e) {
            healthy = false;
            cluster.setFlinkVersion(null);
            log.warn("Cluster check failed: id={}, address={}, error={}", id, cluster.getAddress(), e.getMessage());
        }
        String gatewayStatus = probeGatewayStatus(cluster);
        String clusterStatus = healthy ? ResourceStatus.RUNNING.value() : ResourceStatus.UNREACHABLE.value();
        cluster.setGatewayStatus(gatewayStatus);
        cluster.setStatus(clusterStatus);
        updateById(cluster);
        return new FlinkClusterCheckResponse(healthy, clusterStatus, gatewayStatus, cluster.getFlinkVersion(), null);
    }

    public void ensureSupportedFlink2Cluster(FlinkCluster cluster) {
        if (FlinkClusterRuntimePolicy.isKubernetesApplication(cluster)) {
            String flinkVersion = cluster.getFlinkVersion();
            if (flinkVersion == null || flinkVersion.isBlank()) {
                flinkVersion = FlinkClusterRuntimePolicy.extractVersionFromImage(cluster.getImage());
                cluster.setFlinkVersion(flinkVersion);
                updateById(cluster);
            }
            if (!FlinkClusterRuntimePolicy.isSupportedFlinkVersion(flinkVersion)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "RayFlow 当前仅支持 Flink 2.x 运行时，当前运行时版本: " + (flinkVersion == null ? "未知" : flinkVersion));
            }
            return;
        }
        String flinkVersion = cluster.getFlinkVersion();
        if (flinkVersion == null || flinkVersion.isBlank()) {
            try {
                FlinkRestClient.ClusterProbeResult probeResult =
                        new FlinkRestClient(cluster.getAddress(), flinkProperties.restConnectTimeoutMs(), flinkProperties.restReadTimeoutMs()).probeCluster();
                flinkVersion = probeResult.getFlinkVersion();
                cluster.setFlinkVersion(flinkVersion);
                cluster.setStatus(probeResult.isHealthy() ? ResourceStatus.RUNNING.value() : ResourceStatus.UNREACHABLE.value());
                updateById(cluster);
                if (!probeResult.isHealthy()) {
                    throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink 运行时连接失败，请先测试连接");
                }
            } catch (Exception e) {
                if (e instanceof BusinessException businessException) {
                    throw businessException;
                }
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink 运行时版本探测失败，请先测试连接");
            }
        }
        if (!FlinkClusterRuntimePolicy.isSupportedFlinkVersion(flinkVersion)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "RayFlow 当前仅支持 Flink 2.x 运行时，当前运行时版本: " + (flinkVersion == null ? "未知" : flinkVersion));
        }
    }

    private String probeGatewayStatus(FlinkCluster cluster) {
        if (cluster.getGatewayAddress() == null || cluster.getGatewayAddress().isBlank()) {
            return ResourceStatus.NOT_CONFIGURED.value();
        }
        try {
            boolean healthy = new FlinkSqlGatewayClient(cluster.getGatewayAddress(), flinkProperties.restConnectTimeoutMs(), flinkProperties.restReadTimeoutMs()).isHealthy();
            return healthy ? ResourceStatus.RUNNING.value() : ResourceStatus.UNREACHABLE.value();
        } catch (Exception e) {
            log.warn("SQL Gateway check failed: id={}, address={}, error={}", cluster.getId(), cluster.getGatewayAddress(), e.getMessage());
            return ResourceStatus.UNREACHABLE.value();
        }
    }

    private void ensureTenantManaged(FlinkCluster cluster) {
        if (SCOPE_PLATFORM.equalsIgnoreCase(cluster.getClusterScope())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "平台内置运行时不允许在工作空间侧修改");
        }
    }

    private void encryptKubeConfig(FlinkCluster cluster) {
        if (cluster != null && StringUtils.hasText(cluster.getKubeConfigRef())) {
            cluster.setKubeConfigRef(secretCipher.encrypt(cluster.getKubeConfigRef().trim()));
        }
    }

    public FlinkClusterOverviewResponse getClusterOverview(Long id) {
        FlinkCluster cluster = getRequired(id);
        if (cluster.getAddress() == null || cluster.getAddress().isBlank()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "运行时地址为空，无法获取监控指标");
        }
        try {
            Map<String, Object> overview = new FlinkRestClient(cluster.getAddress(), flinkProperties.restConnectTimeoutMs(), flinkProperties.restReadTimeoutMs()).getOverview();
            if (overview == null) {
                throw new BusinessException(ResultCode.INTERNAL_ERROR.getCode(), "获取 Flink 概览失败");
            }
            return FlinkClusterOverviewResponse.builder()
                    .taskmanagers(asInteger(overview.get("taskmanagers")))
                    .slotsTotal(asInteger(overview.get("slots-total")))
                    .slotsAvailable(asInteger(overview.get("slots-available")))
                    .jobsRunning(asInteger(overview.get("jobs-running")))
                    .jobsFinished(asInteger(overview.get("jobs-finished")))
                    .jobsFailed(asInteger(overview.get("jobs-failed")))
                    .build();
        } catch (Exception e) {
            log.warn("Failed to fetch Flink overview: id={}, error={}", id, e.getMessage());
            throw new BusinessException(ResultCode.INTERNAL_ERROR.getCode(), "无法连接到 Flink 集群 REST API: " + e.getMessage());
        }
    }

    public FlinkRuntimeLogsResponse getRuntimeLogs(Long id) {
        FlinkCluster cluster = requireSessionRuntime(id);
        FlinkRestClient client = restClient(cluster);
        try {
            List<FlinkRuntimeLogsResponse.ProcessLog> processes = new ArrayList<>();
            processes.add(FlinkRuntimeLogsResponse.ProcessLog.builder()
                    .processType("JOB_MANAGER")
                    .processId("jobmanager")
                    .displayName("JobManager")
                    .files(readLogFiles(client.getJobManagerLogs()))
                    .build());
            Object rawTaskManagers = client.getTaskManagers().get("taskmanagers");
            if (rawTaskManagers instanceof List<?> taskManagers) {
                for (Object item : taskManagers) {
                    if (!(item instanceof Map<?, ?> taskManager)) continue;
                    String taskManagerId = String.valueOf(taskManager.get("id"));
                    if (!StringUtils.hasText(taskManagerId) || "null".equals(taskManagerId)) continue;
                    try {
                        processes.add(FlinkRuntimeLogsResponse.ProcessLog.builder()
                                .processType("TASK_MANAGER")
                                .processId(taskManagerId)
                                .displayName("TaskManager · " + taskManagerId)
                                .files(readLogFiles(client.getTaskManagerLogs(taskManagerId)))
                                .build());
                    } catch (Exception e) {
                        log.warn("Failed to list TaskManager logs: clusterId={}, taskManagerId={}, error={}", id, taskManagerId, e.getMessage());
                        processes.add(FlinkRuntimeLogsResponse.ProcessLog.builder()
                                .processType("TASK_MANAGER")
                                .processId(taskManagerId)
                                .displayName("TaskManager · " + taskManagerId)
                                .files(List.of())
                                .error("该 TaskManager 日志暂不可用")
                                .build());
                    }
                }
            }
            return FlinkRuntimeLogsResponse.builder().processes(processes).build();
        } catch (Exception e) {
            log.warn("Failed to list Flink runtime logs: id={}, error={}", id, e.getMessage());
            throw new BusinessException(ResultCode.INTERNAL_ERROR.getCode(), "读取 Flink 运行日志列表失败: " + e.getMessage());
        }
    }

    public FlinkRuntimeLogContentResponse getRuntimeLogContent(
            Long id, String processType, String processId, String fileName) {
        FlinkCluster cluster = requireSessionRuntime(id);
        String normalizedType = processType == null ? "" : processType.trim().toUpperCase();
        if (!List.of("JOB_MANAGER", "TASK_MANAGER").contains(normalizedType)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "未知的 Flink 进程类型");
        }
        if (!StringUtils.hasText(fileName) || fileName.contains("/") || fileName.contains("\\") || fileName.contains("..")) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "日志文件名不合法");
        }
        FlinkRestClient client = restClient(cluster);
        try {
            Map<String, Object> availableLogs;
            if ("JOB_MANAGER".equals(normalizedType)) {
                availableLogs = client.getJobManagerLogs();
                processId = "jobmanager";
            } else {
                if (!StringUtils.hasText(processId)) {
                    throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "TaskManager ID 不能为空");
                }
                availableLogs = client.getTaskManagerLogs(processId);
            }
            boolean exists = readLogFiles(availableLogs).stream().anyMatch(file -> fileName.equals(file.getName()));
            if (!exists) {
                throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "Flink 日志文件不存在");
            }
            FlinkRestClient.LogFileContent logContent = "JOB_MANAGER".equals(normalizedType)
                    ? client.getJobManagerLogFile(fileName, MAX_LOG_CONTENT_BYTES)
                    : client.getTaskManagerLogFile(processId, fileName, MAX_LOG_CONTENT_BYTES);
            return FlinkRuntimeLogContentResponse.builder()
                    .processType(normalizedType)
                    .processId(processId)
                    .fileName(fileName)
                    .content(logContent == null ? "" : logContent.getContent())
                    .truncated(logContent != null && logContent.isTruncated())
                    .build();
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            log.warn("Failed to read Flink runtime log: id={}, process={}, file={}, error={}", id, processId, fileName, e.getMessage());
            throw new BusinessException(ResultCode.INTERNAL_ERROR.getCode(), "读取 Flink 运行日志失败: " + e.getMessage());
        }
    }

    private FlinkCluster requireSessionRuntime(Long id) {
        FlinkCluster cluster = getRequired(id);
        if (!"session".equalsIgnoreCase(cluster.getDeploymentMode())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "运行时日志仅支持具有固定 REST 地址的 Session 集群");
        }
        if (!StringUtils.hasText(cluster.getAddress())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "运行时 REST 地址为空");
        }
        return cluster;
    }

    private FlinkRestClient restClient(FlinkCluster cluster) {
        return new FlinkRestClient(cluster.getAddress(), flinkProperties.restConnectTimeoutMs(), flinkProperties.restReadTimeoutMs());
    }

    private List<FlinkRuntimeLogsResponse.LogFile> readLogFiles(Map<String, Object> response) {
        List<FlinkRuntimeLogsResponse.LogFile> files = new ArrayList<>();
        Object rawLogs = response == null ? null : response.get("logs");
        if (!(rawLogs instanceof List<?> logs)) return files;
        for (Object item : logs) {
            if (!(item instanceof Map<?, ?> logFile)) continue;
            Object rawName = logFile.get("name");
            if (rawName == null || !StringUtils.hasText(rawName.toString())) continue;
            Object rawSize = logFile.get("size");
            Long size = rawSize instanceof Number number ? number.longValue() : null;
            files.add(FlinkRuntimeLogsResponse.LogFile.builder().name(rawName.toString()).size(size).build());
        }
        files.sort(Comparator.comparing(FlinkRuntimeLogsResponse.LogFile::getName));
        return files;
    }

    private Integer asInteger(Object obj) {
        if (obj == null) return 0;
        if (obj instanceof Number) {
            return ((Number) obj).intValue();
        }
        try {
            return Integer.parseInt(obj.toString());
        } catch (NumberFormatException e) {
            return 0;
        }
    }
}
