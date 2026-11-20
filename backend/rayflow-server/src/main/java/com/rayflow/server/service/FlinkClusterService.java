package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.mapper.FlinkClusterMapper;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.mapper.JobExecutionMapper;
import com.rayflow.server.model.entity.JobExecution;
import com.rayflow.server.service.submit.K8sSessionRuntimeService;
import org.springframework.transaction.annotation.Transactional;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.enums.ResourceStatus;
import com.rayflow.server.model.enums.PlatformRole;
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
import org.springframework.beans.BeanUtils;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.List;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;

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
    private final JobMapper jobMapper;
    private final K8sOperatorApplicationSubmitter k8sOperatorApplicationSubmitter;
    private final RayflowFlinkProperties flinkProperties;
    private final K8sSessionRuntimeService sessionRuntimeService;
    private final JobExecutionMapper jobExecutionMapper;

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

    public FlinkClusterResponse toResponse(FlinkCluster cluster) {
        User user = tenantAccessService.requireCurrentUser();
        return toResponse(cluster, PlatformRole.SUPER_ADMIN.equalsIgnoreCase(user.getRole()));
    }

    public Function<FlinkCluster, FlinkClusterResponse> responseMapper() {
        User user = tenantAccessService.requireCurrentUser();
        boolean revealKubeConfig = PlatformRole.SUPER_ADMIN.equalsIgnoreCase(user.getRole());
        return cluster -> toResponse(cluster, revealKubeConfig);
    }

    private FlinkClusterResponse toResponse(FlinkCluster cluster, boolean revealKubeConfig) {
        if (revealKubeConfig) {
            String kubeConfig = StringUtils.hasText(cluster.getKubeConfigRef())
                    ? secretCipher.decrypt(cluster.getKubeConfigRef()) : null;
            return FlinkClusterResponse.from(cluster, kubeConfig);
        }
        return FlinkClusterResponse.from(cluster);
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
        GatewayResourcePolicy.discardDisabledDraft(cluster);
        FlinkClusterRuntimePolicy.normalizeRuntimeFields(cluster);
        FlinkClusterRuntimePolicy.validateRuntimeFields(cluster);
        encryptKubeConfig(cluster);
        cluster.setTenantId(tenantAccessService.requireCurrentTenantId());
        cluster.setClusterScope(SCOPE_TENANT);
        cluster.setPendingRestart(false);
        if (cluster.getGatewayAutoStart() == null) cluster.setGatewayAutoStart(true);
        if (FlinkK8sMode.isSession(cluster)) {
            cluster.setStatus(ResourceStatus.STOPPED.value());
            cluster.setAddress(null);
        }
        cluster.setGatewayStatus(FlinkClusterRuntimePolicy.resolveGatewayStatus(cluster.getGatewayAddress()));
        save(cluster);
    }

    @Transactional
    public void updateCluster(Long id, FlinkCluster cluster) {
        FlinkCluster existing = getRequired(id);
        ensureTenantManaged(existing);
        if (FlinkK8sMode.isSession(existing) || FlinkK8sMode.isSession(cluster)) {
            if (!FlinkK8sMode.isSession(existing) || !FlinkK8sMode.isSession(cluster)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "不能将已有运行时切换为或切出 K8s Session，请新建运行时");
            }
            existing = lockSession(existing);
        }
        cluster.setId(existing.getId());
        if (cluster.getFlinkConfig() == null) cluster.setFlinkConfig(existing.getFlinkConfig());
        if (!cluster.isMaxTaskManagersSpecified() && cluster.getMaxTaskManagers() == null) cluster.setMaxTaskManagers(existing.getMaxTaskManagers());
        GatewayResourcePolicy.discardDisabledDraft(cluster);
        if (cluster.getGatewayAutoStart() == null) cluster.setGatewayAutoStart(!Boolean.FALSE.equals(existing.getGatewayAutoStart()));
        if (cluster.getGatewayCpuRequest() == null) cluster.setGatewayCpuRequest(existing.getGatewayCpuRequest());
        if (cluster.getGatewayCpuLimit() == null) cluster.setGatewayCpuLimit(existing.getGatewayCpuLimit());
        if (cluster.getGatewayMemoryRequestMiB() == null) cluster.setGatewayMemoryRequestMiB(existing.getGatewayMemoryRequestMiB());
        if (cluster.getGatewayMemoryLimitMiB() == null) cluster.setGatewayMemoryLimitMiB(existing.getGatewayMemoryLimitMiB());
        if (cluster.getGatewayHeapMiB() == null) cluster.setGatewayHeapMiB(existing.getGatewayHeapMiB());
        cluster.setTenantId(existing.getTenantId());
        cluster.setClusterScope(existing.getClusterScope());
        FlinkClusterRuntimePolicy.normalizeRuntimeFields(cluster);
        FlinkClusterRuntimePolicy.validateRuntimeFields(cluster);
        if (FlinkClusterResponse.SECRET_MASK.equals(cluster.getKubeConfigRef())) {
            cluster.setKubeConfigRef(existing.getKubeConfigRef());
        } else if (Objects.equals(cluster.getKubeConfigRef(), secretCipher.decrypt(existing.getKubeConfigRef()))) {
            // Encryption uses a random IV. Keep the stored ciphertext when a privileged
            // editor submits the same plaintext, so a no-op save does not look like a
            // K8s Session configuration change and trigger an unnecessary restart.
            cluster.setKubeConfigRef(existing.getKubeConfigRef());
        } else {
            encryptKubeConfig(cluster);
        }
        if (FlinkK8sMode.isSession(cluster)) {
            boolean restartRequired = hasSessionConfigurationChanges(existing, cluster);
            boolean alreadyPending = Boolean.TRUE.equals(existing.getPendingRestart());
            boolean pending = alreadyPending
                    || (restartRequired && !ResourceStatus.STOPPED.value().equals(existing.getStatus()));
            cluster.setPendingRestart(pending);
            if (pending && alreadyPending) {
                cluster.setPendingRestartNamespaceName(existing.getPendingRestartNamespaceName());
                cluster.setPendingRestartKubeConfigRef(existing.getPendingRestartKubeConfigRef());
            } else if (pending) {
                cluster.setPendingRestartNamespaceName(existing.getNamespaceName());
                cluster.setPendingRestartKubeConfigRef(existing.getKubeConfigRef());
            } else {
                cluster.setPendingRestartNamespaceName(null);
                cluster.setPendingRestartKubeConfigRef(null);
            }
            // Session settings are desired state for the next restart. Preserve the
            // currently observed runtime state and endpoints while it keeps running.
            cluster.setAddress(existing.getAddress());
            cluster.setStatus(existing.getStatus());
            cluster.setGatewayAddress(existing.getGatewayAddress());
            cluster.setGatewayStatus(existing.getGatewayStatus());
        } else if (FlinkClusterRuntimePolicy.isKubernetesApplication(cluster)) {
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
        if (FlinkK8sMode.isSession(cluster)) {
            // MyBatis skips null entity fields by default. Explicitly clear optional
            // Session settings so removing a template/credential/directory really works.
            lambdaUpdate().eq(FlinkCluster::getId, cluster.getId())
                    .set(cluster.getMaxTaskManagers() == null, FlinkCluster::getMaxTaskManagers, null)
                    .set(cluster.getPodTemplate() == null, FlinkCluster::getPodTemplate, null)
                    .set(cluster.getKubeConfigRef() == null, FlinkCluster::getKubeConfigRef, null)
                    .set(cluster.getCheckpointDir() == null, FlinkCluster::getCheckpointDir, null)
                    .set(cluster.getSavepointDir() == null, FlinkCluster::getSavepointDir, null)
                    .set(cluster.getServiceAccount() == null, FlinkCluster::getServiceAccount, null)
                    .set(cluster.getPendingRestartNamespaceName() == null, FlinkCluster::getPendingRestartNamespaceName, null)
                    .set(cluster.getPendingRestartKubeConfigRef() == null, FlinkCluster::getPendingRestartKubeConfigRef, null)
                    .set(cluster.getDescription() == null, FlinkCluster::getDescription, null)
                    .update(cluster);
        } else {
            updateById(cluster);
        }
    }

    private boolean hasSessionConfigurationChanges(FlinkCluster current, FlinkCluster requested) {
        FlinkCluster before = new FlinkCluster();
        FlinkCluster after = new FlinkCluster();
        BeanUtils.copyProperties(current, before);
        BeanUtils.copyProperties(requested, after);
        // Normalize legacy rows so saving their implicit defaults does not look like a change.
        FlinkClusterRuntimePolicy.normalizeRuntimeFields(before);
        FlinkClusterRuntimePolicy.normalizeRuntimeFields(after);
        boolean gatewayChanged = !Objects.equals(!Boolean.FALSE.equals(before.getGatewayAutoStart()),
                !Boolean.FALSE.equals(after.getGatewayAutoStart()));
        if (!gatewayChanged && !Boolean.FALSE.equals(after.getGatewayAutoStart())) {
            try {
                gatewayChanged = !GatewayResourcePolicy.resolve(before).equals(GatewayResourcePolicy.resolve(after));
            } catch (BusinessException invalidSavedGatewaySettings) {
                gatewayChanged = true;
            }
        } else if (!gatewayChanged) {
            gatewayChanged = !Objects.equals(before.getGatewayCpuRequest(), after.getGatewayCpuRequest())
                    || !Objects.equals(before.getGatewayCpuLimit(), after.getGatewayCpuLimit())
                    || !Objects.equals(before.getGatewayMemoryRequestMiB(), after.getGatewayMemoryRequestMiB())
                    || !Objects.equals(before.getGatewayMemoryLimitMiB(), after.getGatewayMemoryLimitMiB())
                    || !Objects.equals(before.getGatewayHeapMiB(), after.getGatewayHeapMiB());
        }
        return !Objects.equals(before.getClusterType(), after.getClusterType())
                || !Objects.equals(before.getDeploymentMode(), after.getDeploymentMode())
                || !Objects.equals(before.getNamespaceName(), after.getNamespaceName())
                || !Objects.equals(before.getServiceAccount(), after.getServiceAccount())
                || !Objects.equals(before.getImage(), after.getImage())
                || !Objects.equals(before.getImagePullPolicy(), after.getImagePullPolicy())
                || !Objects.equals(before.getServiceExposureType(), after.getServiceExposureType())
                || gatewayChanged
                || !Objects.equals(before.getKubeConfigRef(), after.getKubeConfigRef())
                || !Objects.equals(before.getPodTemplate(), after.getPodTemplate())
                || !Objects.equals(before.getFlinkConfig(), after.getFlinkConfig())
                || !Objects.equals(before.getDefaultJobManagerMemory(), after.getDefaultJobManagerMemory())
                || !Objects.equals(before.getDefaultJobManagerCpu(), after.getDefaultJobManagerCpu())
                || !Objects.equals(before.getDefaultTaskManagerMemory(), after.getDefaultTaskManagerMemory())
                || !Objects.equals(before.getDefaultTaskManagerCpu(), after.getDefaultTaskManagerCpu())
                || !Objects.equals(before.getDefaultTaskSlots(), after.getDefaultTaskSlots())
                || !Objects.equals(before.getMaxTaskManagers(), after.getMaxTaskManagers());
    }

    private FlinkCluster activeSessionContext(FlinkCluster cluster) {
        if (!Boolean.TRUE.equals(cluster.getPendingRestart())) return cluster;
        FlinkCluster active = new FlinkCluster();
        BeanUtils.copyProperties(cluster, active);
        active.setNamespaceName(cluster.getPendingRestartNamespaceName());
        active.setKubeConfigRef(cluster.getPendingRestartKubeConfigRef());
        return active;
    }

    public IPage<Job> listRuntimeReferences(Long id, int page, int size, String keyword) {
        FlinkCluster cluster = getRequired(id);
        var query = Wrappers.lambdaQuery(Job.class)
                .select(Job::getId, Job::getJobName, Job::getJobType, Job::getStatus)
                .eq(Job::getClusterId, cluster.getId())
                .eq(Job::getTenantId, tenantAccessService.requireCurrentTenantId())
                .orderByAsc(Job::getId);
        if (StringUtils.hasText(keyword)) {
            String term = keyword.trim();
            if (term.length() > 128) throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "搜索内容不能超过 128 字符");
            query.and(w -> {
                w.like(Job::getJobName, term);
                if (term.matches("[0-9]{1,19}")) {
                    try {
                        long jobId = Long.parseLong(term);
                        w.or().eq(Job::getId, jobId);
                    } catch (NumberFormatException ignored) {
                        // A numeric job name can exceed the ID range; retain the name search.
                    }
                }
            });
        }
        return jobMapper.selectPage(new Page<>(Math.max(1, page), Math.max(1, Math.min(100, size))), query);
    }

    @Transactional
    public void deleteCluster(Long id) {
        FlinkCluster cluster = getRequired(id);
        ensureTenantManaged(cluster);
        if (FlinkK8sMode.isSession(cluster)) {
            cluster = lockSession(cluster);
            assertNoSessionExecutions(cluster);
            if (sessionRuntimeService.exists(cluster)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "请先停止 Session 并等待 K8s 资源清理完成，再删除运行时");
            }
        }
        long jobCount = jobMapper.selectCount(com.baomidou.mybatisplus.core.toolkit.Wrappers
                .lambdaQuery(Job.class)
                .eq(Job::getClusterId, cluster.getId())
                .eq(Job::getTenantId, tenantAccessService.requireCurrentTenantId()));
        if (jobCount > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "运行时被 " + jobCount + " 个作业引用，不能删除；请在运行时“更多 → 查看引用作业”中定位，修改作业绑定后重试");
        }
        removeById(id);
    }

    /**
     * 检查集群连通性
     */
    @Transactional
    public FlinkClusterCheckResponse checkCluster(Long id) {
        FlinkCluster cluster = getRequired(id);
        if (FlinkK8sMode.isSession(cluster)) return checkSession(lockSession(cluster));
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
        if (FlinkK8sMode.isSession(cluster) && !ResourceStatus.RUNNING.value().equals(cluster.getStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "K8s Session 尚未就绪，请先启动并检查运行时");
        }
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

    public String checkGateway(Long id) {
        FlinkCluster cluster = getRequired(id);
        String status = probeGatewayStatus(cluster);
        // Gateway-only check must not overwrite REST status, version or resource configuration.
        lambdaUpdate().eq(FlinkCluster::getId, id)
                .set(FlinkCluster::getGatewayStatus, status).update();
        return status;
    }

    String probeGatewayStatus(FlinkCluster cluster) {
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

    private FlinkCluster lockSession(FlinkCluster cluster) {
        FlinkCluster locked = baseMapper.selectOne(Wrappers.<FlinkCluster>lambdaQuery().eq(FlinkCluster::getId, cluster.getId()).last("FOR UPDATE"));
        if (locked == null) throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "运行时已被删除，请刷新后重试");
        return locked;
    }

    /** Called within the job submission transaction; serializes against runtime stop. */
    public FlinkCluster lockSessionForSubmission(FlinkCluster cluster) {
        if (!FlinkK8sMode.isSession(cluster)) return cluster;
        FlinkCluster locked = lockSession(cluster);
        FlinkClusterCheckResponse check = checkSession(locked);
        if (!ResourceStatus.RUNNING.value().equals(locked.getStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), check.getFailureReason());
        }
        return locked;
    }

    private void assertNoSessionExecutions(FlinkCluster cluster) {
        long jobs = jobMapper.selectCount(Wrappers.<Job>lambdaQuery().eq(Job::getClusterId, cluster.getId())
                .in(Job::getStatus, "RUNNING", "SUBMITTING"));
        long executions = jobExecutionMapper.selectCount(Wrappers.<JobExecution>lambdaQuery()
                .eq(JobExecution::getRuntimeClusterId, cluster.getId())
                .notIn(JobExecution::getStatus, "FINISHED", "FAILED", "CANCELED", "CANCELLED", "SUSPENDED"));
        if (jobs > 0 || executions > 0) throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Session 仍有运行或提交中的作业，请先停止作业");
    }

    @Transactional
    public FlinkClusterCheckResponse startSession(Long id) {
        FlinkCluster cluster = getRequired(id);
        ensureTenantManaged(cluster);
        if (!FlinkK8sMode.isSession(cluster)) throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "仅 K8s Session 支持启动共享运行时");
        cluster = lockSession(cluster);
        if (Boolean.TRUE.equals(cluster.getPendingRestart())
                && sessionRuntimeService.exists(activeSessionContext(cluster))) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Session 旧资源仍在运行或清理中，请等待停止完成后再启动以应用待重启配置");
        }
        boolean created = sessionRuntimeService.start(cluster);
        if (created && Boolean.TRUE.equals(cluster.getPendingRestart())) {
            cluster.setPendingRestart(false);
            cluster.setPendingRestartNamespaceName(null);
            cluster.setPendingRestartKubeConfigRef(null);
            lambdaUpdate().eq(FlinkCluster::getId, cluster.getId())
                    .set(FlinkCluster::getPendingRestart, false)
                    .set(FlinkCluster::getPendingRestartNamespaceName, null)
                    .set(FlinkCluster::getPendingRestartKubeConfigRef, null).update();
        }
        return checkSession(cluster);
    }

    @Transactional
    public FlinkClusterCheckResponse stopSession(Long id) {
        FlinkCluster cluster = getRequired(id);
        ensureTenantManaged(cluster);
        if (!FlinkK8sMode.isSession(cluster)) throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "仅 K8s Session 支持停止共享运行时");
        cluster = lockSession(cluster);
        assertNoSessionExecutions(cluster);
        sessionRuntimeService.stop(activeSessionContext(cluster));
        return checkSession(cluster);
    }

    @Transactional
    public FlinkClusterCheckResponse forceCleanupSession(Long id) {
        FlinkCluster cluster = getRequired(id);
        ensureTenantManaged(cluster);
        if (!FlinkK8sMode.isSession(cluster)) throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "仅 K8s Session 支持强制清理");
        cluster = lockSession(cluster);
        assertNoSessionExecutions(cluster);
        sessionRuntimeService.forceCleanup(activeSessionContext(cluster));
        lambdaUpdate().eq(FlinkCluster::getId, cluster.getId())
                .set(FlinkCluster::getStatus, ResourceStatus.STOPPED.value())
                .set(FlinkCluster::getAddress, null)
                .set(FlinkCluster::getGatewayStatus, "NOT_CONFIGURED")
                .set(FlinkCluster::getGatewayAddress, null).update();
        return new FlinkClusterCheckResponse(false, ResourceStatus.STOPPED.value(), "NOT_CONFIGURED",
                cluster.getFlinkVersion(), "Session Kubernetes 资源已清理；待重启配置将在下次启动时应用");
    }

    private FlinkClusterCheckResponse checkSession(FlinkCluster cluster) {
        K8sSessionRuntimeService.SessionStatus status;
        try { status = sessionRuntimeService.status(activeSessionContext(cluster)); }
        catch (Exception e) { status = new K8sSessionRuntimeService.SessionStatus("UNREACHABLE", null, e.getMessage()); }
        cluster.setStatus(status.status());
        cluster.setAddress(status.address());
        cluster.setGatewayStatus(status.gatewayStatus());
        cluster.setGatewayAddress(status.gatewayAddress());
        lambdaUpdate().eq(FlinkCluster::getId, cluster.getId())
                .set(FlinkCluster::getStatus, status.status()).set(FlinkCluster::getAddress, status.address())
                .set(FlinkCluster::getGatewayStatus, status.gatewayStatus())
                .set(FlinkCluster::getGatewayAddress, status.gatewayAddress()).update();
        return new FlinkClusterCheckResponse("RUNNING".equals(status.status()), status.status(),
                status.gatewayStatus(), cluster.getFlinkVersion(), status.failureReason());
    }

    @Transactional
    public FlinkClusterCheckResponse controlSessionGateway(Long id, boolean start) {
        FlinkCluster cluster = getRequired(id);
        ensureTenantManaged(cluster);
        if (!FlinkK8sMode.isSession(cluster)) throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "仅 K8s Session 支持独立控制 SQL Gateway");
        cluster = lockSession(cluster);
        if (start && Boolean.TRUE.equals(cluster.getPendingRestart())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Session 配置待重启，请先停止并重新启动 Session 后再启动 Gateway");
        }
        // Same runtime lock as submission: never race with an in-flight submit.
        if (!start) {
            long submitting = jobMapper.selectCount(Wrappers.<Job>lambdaQuery().eq(Job::getClusterId, cluster.getId())
                    .eq(Job::getStatus, "SUBMITTING"));
            long executions = jobExecutionMapper.selectCount(Wrappers.<JobExecution>lambdaQuery()
                    .eq(JobExecution::getRuntimeClusterId, cluster.getId()).eq(JobExecution::getStatus, "SUBMITTING"));
            if (submitting > 0 || executions > 0) throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Session 有正在提交的作业，请等待提交完成后关闭 Gateway");
        }
        sessionRuntimeService.controlGateway(activeSessionContext(cluster), start);
        return checkSession(cluster);
    }

    @Transactional
    public void updateGatewayResources(Long id, FlinkCluster settings) {
        FlinkCluster cluster = getRequired(id);
        ensureTenantManaged(cluster);
        if (!FlinkK8sMode.isSession(cluster)) throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "仅 K8s Session 支持配置 SQL Gateway 资源");
        cluster = lockSession(cluster);
        var spec = GatewayResourcePolicy.resolve(settings);
        lambdaUpdate().eq(FlinkCluster::getId, cluster.getId())
                .set(FlinkCluster::getGatewayCpuRequest, spec.cpuRequest())
                .set(FlinkCluster::getGatewayCpuLimit, spec.cpuLimit())
                .set(FlinkCluster::getGatewayMemoryRequestMiB, spec.memoryRequestMiB())
                .set(FlinkCluster::getGatewayMemoryLimitMiB, spec.memoryLimitMiB())
                .set(FlinkCluster::getGatewayHeapMiB, spec.heapMiB()).update();
    }

    public String exportKubeConfig(Long id) {
        FlinkCluster cluster = getRequired(id);
        ensureTenantManaged(cluster);
        if (!"kubernetes".equalsIgnoreCase(cluster.getClusterType())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "仅 Kubernetes 运行时支持导出 Kube Config");
        }
        return StringUtils.hasText(cluster.getKubeConfigRef())
                ? secretCipher.decrypt(cluster.getKubeConfigRef()) : "";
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
        if (!FlinkRuntimeMode.isSession(cluster)) {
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
