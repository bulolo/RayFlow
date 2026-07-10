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
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.flink.client.FlinkRestClient;
import com.rayflow.flink.client.FlinkSqlGatewayClient;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.List;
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
        normalizeRuntimeFields(cluster);
        validateRuntimeFields(cluster);
        encryptKubeConfig(cluster);
        cluster.setTenantId(tenantAccessService.requireCurrentTenantId());
        cluster.setClusterScope(SCOPE_TENANT);
        cluster.setGatewayStatus(resolveGatewayStatus(cluster.getGatewayAddress()));
        save(cluster);
    }

    public void updateCluster(Long id, FlinkCluster cluster) {
        FlinkCluster existing = getRequired(id);
        ensureTenantManaged(existing);
        cluster.setId(existing.getId());
        cluster.setTenantId(existing.getTenantId());
        cluster.setClusterScope(existing.getClusterScope());
        normalizeRuntimeFields(cluster);
        validateRuntimeFields(cluster);
        if (FlinkClusterResponse.SECRET_MASK.equals(cluster.getKubeConfigRef())) {
            cluster.setKubeConfigRef(existing.getKubeConfigRef());
        } else {
            encryptKubeConfig(cluster);
        }
        boolean isK8sApp = "kubernetes".equalsIgnoreCase(cluster.getClusterType())
                && "application".equalsIgnoreCase(cluster.getDeploymentMode());
        if (isK8sApp) {
            // K8s Application: no REST address to probe; track image changes instead
            cluster.setStatus(existing.getStatus());
            if (sameValue(existing.getImage(), cluster.getImage())) {
                // Image unchanged: keep existing version
                cluster.setFlinkVersion(existing.getFlinkVersion());
            } else {
                // Image changed: extract new version from the tag
                cluster.setFlinkVersion(extractVersionFromImage(cluster.getImage()));
            }
        } else if (!sameValue(existing.getAddress(), cluster.getAddress())) {
            cluster.setStatus(ResourceStatus.UNREACHABLE.value());
            cluster.setFlinkVersion(null);
        } else {
            cluster.setStatus(existing.getStatus());
            cluster.setFlinkVersion(existing.getFlinkVersion());
        }
        if (!sameValue(existing.getGatewayAddress(), cluster.getGatewayAddress())) {
            cluster.setGatewayStatus(resolveGatewayStatus(cluster.getGatewayAddress()));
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
        if ("kubernetes".equalsIgnoreCase(cluster.getClusterType()) && "application".equalsIgnoreCase(cluster.getDeploymentMode())) {
            log.info("K8s Application cluster check: id={}, namespace={}", id, cluster.getNamespaceName());
            boolean k8sHealthy;
            try {
                k8sOperatorApplicationSubmitter.preflight(cluster);
                k8sHealthy = true;
            } catch (Exception e) {
                k8sHealthy = false;
                log.warn("Kubernetes preflight failed: clusterId={}, error={}", cluster.getId(), e.getMessage());
            }
            cluster.setStatus(k8sHealthy ? ResourceStatus.RUNNING.value() : ResourceStatus.UNREACHABLE.value());
            cluster.setGatewayStatus(ResourceStatus.NOT_CONFIGURED.value());
            updateById(cluster);
            return new FlinkClusterCheckResponse(k8sHealthy, cluster.getStatus(), cluster.getGatewayStatus(), cluster.getFlinkVersion());
        }
        log.info("Cluster check: id={}, address={}", id, cluster.getAddress());
        boolean healthy;
        try {
            FlinkRestClient.ClusterProbeResult probeResult =
                    new FlinkRestClient(cluster.getAddress(), flinkProperties.restConnectTimeoutMs(), flinkProperties.restReadTimeoutMs()).probeCluster();
            healthy = probeResult.isHealthy();
            cluster.setFlinkVersion(probeResult.getFlinkVersion());
            if (healthy && !isSupportedFlinkVersion(probeResult.getFlinkVersion())) {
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
        return new FlinkClusterCheckResponse(healthy, clusterStatus, gatewayStatus, cluster.getFlinkVersion());
    }

    public void ensureSupportedFlink2Cluster(FlinkCluster cluster) {
        if ("kubernetes".equalsIgnoreCase(cluster.getClusterType()) && "application".equalsIgnoreCase(cluster.getDeploymentMode())) {
            String flinkVersion = cluster.getFlinkVersion();
            if (flinkVersion == null || flinkVersion.isBlank()) {
                flinkVersion = extractVersionFromImage(cluster.getImage());
                cluster.setFlinkVersion(flinkVersion);
                updateById(cluster);
            }
            if (!isSupportedFlinkVersion(flinkVersion)) {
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
        if (!isSupportedFlinkVersion(flinkVersion)) {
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

    private static String resolveGatewayStatus(String gatewayAddress) {
        return gatewayAddress == null || gatewayAddress.isBlank()
                ? ResourceStatus.NOT_CONFIGURED.value()
                : ResourceStatus.UNREACHABLE.value();
    }

    private static boolean isSupportedFlinkVersion(String flinkVersion) {
        return flinkVersion != null && flinkVersion.trim().startsWith("2.");
    }

    private static void normalizeRuntimeFields(FlinkCluster cluster) {
        if (cluster.getClusterType() == null || cluster.getClusterType().isBlank()) {
            cluster.setClusterType("standalone");
        }
        if ("kubernetes".equalsIgnoreCase(cluster.getClusterType())) {
            if (!StringUtils.hasText(cluster.getImage())) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "K8s Application 运行时必须配置 Flink 基础镜像");
            }
            cluster.setDeploymentMode("application");
            if (cluster.getServiceExposureType() == null || cluster.getServiceExposureType().isBlank()) {
                cluster.setServiceExposureType("CLUSTER_IP");
            }
            cluster.setAddress(null);
            cluster.setGatewayAddress(null);
            cluster.setGatewayStatus(ResourceStatus.NOT_CONFIGURED.value());
            if (cluster.getFlinkVersion() == null || cluster.getFlinkVersion().isBlank()) {
                cluster.setFlinkVersion(extractVersionFromImage(cluster.getImage()));
            }
            if (cluster.getDefaultJobManagerMemory() == null || cluster.getDefaultJobManagerMemory().isBlank()) {
                cluster.setDefaultJobManagerMemory("1024m");
            }
            if (cluster.getDefaultJobManagerCpu() == null || cluster.getDefaultJobManagerCpu() <= 0) {
                cluster.setDefaultJobManagerCpu(1.0d);
            }
            if (cluster.getDefaultTaskManagerMemory() == null || cluster.getDefaultTaskManagerMemory().isBlank()) {
                cluster.setDefaultTaskManagerMemory("1024m");
            }
            if (cluster.getDefaultTaskManagerCpu() == null || cluster.getDefaultTaskManagerCpu() <= 0) {
                cluster.setDefaultTaskManagerCpu(1.0d);
            }
            if (cluster.getDefaultTaskSlots() == null || cluster.getDefaultTaskSlots() <= 0) {
                cluster.setDefaultTaskSlots(1);
            }
        } else {
            cluster.setClusterType("standalone");
            cluster.setDeploymentMode("session");
            cluster.setNamespaceName(null);
            cluster.setServiceAccount(null);
            cluster.setServiceExposureType(null);
            cluster.setKubeConfigRef(null);
            cluster.setPodTemplate(null);
            cluster.setDefaultJobManagerMemory(null);
            cluster.setDefaultJobManagerCpu(null);
            cluster.setDefaultTaskManagerMemory(null);
            cluster.setDefaultTaskManagerCpu(null);
            cluster.setDefaultTaskSlots(null);
        }
        if (cluster.getImagePullPolicy() == null || cluster.getImagePullPolicy().isBlank()) {
            cluster.setImagePullPolicy("IfNotPresent");
        }
    }

    /**
     * 从镜像名称的 tag 段提取版本号（如 flink:2.2.1 → "2.2.1"）。
     * 若无法提取则返回默认值 "2.2.1"。
     */
    private static String extractVersionFromImage(String image) {
        if (image != null && !image.isBlank()) {
            String trimmed = image.trim();
            int colonIndex = trimmed.lastIndexOf(':');
            if (colonIndex != -1 && colonIndex < trimmed.length() - 1) {
                String tag = trimmed.substring(colonIndex + 1);
                java.util.regex.Matcher matcher = java.util.regex.Pattern.compile("^\\d+\\.\\d+(\\.\\d+)?").matcher(tag);
                if (matcher.find()) {
                    return matcher.group();
                }
            }
        }
        return "2.2.1";
    }

    private static void validateRuntimeFields(FlinkCluster cluster) {
        if ("kubernetes".equalsIgnoreCase(cluster.getClusterType())) {
            String exposureType = cluster.getServiceExposureType();
            if (!"CLUSTER_IP".equalsIgnoreCase(exposureType)
                    && !"NODE_PORT".equalsIgnoreCase(exposureType)
                    && !"LOAD_BALANCER".equalsIgnoreCase(exposureType)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "K8s Application 服务对外类型仅支持 ClusterIP、NodePort、LoadBalancer");
            }
            return;
        }
        if (cluster.getAddress() == null || cluster.getAddress().isBlank()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Standalone 运行时必须填写 REST 地址");
        }
    }

    private void ensureTenantManaged(FlinkCluster cluster) {
        if (SCOPE_PLATFORM.equalsIgnoreCase(cluster.getClusterScope())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "平台内置运行时不允许在租户侧修改");
        }
    }

    private static boolean sameValue(String left, String right) {
        String normalizedLeft = left == null ? "" : left.trim();
        String normalizedRight = right == null ? "" : right.trim();
        return normalizedLeft.equals(normalizedRight);
    }

    private void encryptKubeConfig(FlinkCluster cluster) {
        if (cluster != null && StringUtils.hasText(cluster.getKubeConfigRef())) {
            cluster.setKubeConfigRef(secretCipher.encrypt(cluster.getKubeConfigRef().trim()));
        }
    }

    @EventListener(ApplicationReadyEvent.class)
    public void encryptLegacyKubeConfigs() {
        lambdaQuery()
                .isNotNull(FlinkCluster::getKubeConfigRef)
                .list()
                .forEach(cluster -> {
                    String encrypted = secretCipher.encrypt(cluster.getKubeConfigRef());
                    if (!encrypted.equals(cluster.getKubeConfigRef())) {
                        lambdaUpdate()
                                .eq(FlinkCluster::getId, cluster.getId())
                                .set(FlinkCluster::getKubeConfigRef, encrypted)
                                .update();
                    }
                });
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
