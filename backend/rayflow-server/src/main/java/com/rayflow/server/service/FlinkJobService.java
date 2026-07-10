package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.config.properties.RayflowStreamParkProperties;
import com.rayflow.server.mapper.FlinkJobMapper;
import com.rayflow.server.mapper.FlinkJobVersionMapper;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.FlinkJobExecution;
import com.rayflow.server.model.entity.FlinkJobVersion;
import com.rayflow.server.model.enums.FlinkJobStatus;
import com.rayflow.server.model.enums.PublishStatus;
import com.rayflow.server.model.response.flink.FlinkJobResponse;
import com.rayflow.server.model.response.flink.FlinkK8sDiagnosticsResponse;
import com.rayflow.server.model.vo.SortRequestParams;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Flink 作业服务
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class FlinkJobService extends ServiceImpl<FlinkJobMapper, FlinkJob> {

    private final FlinkClusterService flinkClusterService;
    private final TenantAccessService tenantAccessService;
    private final K8sOperatorApplicationSubmitter k8sOperatorApplicationSubmitter;
    private final VariableService variableService;
    private final FlinkJobExecutionService flinkJobExecutionService;
    private final FlinkJobStatusSyncService flinkJobStatusSyncService;
    private final FlinkJobVersionMapper flinkJobVersionMapper;
    private final FlinkJobVersionService flinkJobVersionService;
    private final SystemDefaultsService systemDefaultsService;
    private final ImageRegistryConfigService imageRegistryConfigService;
    private final ObjectMapper objectMapper;
    private final RayflowStreamParkProperties streamParkProperties;

    private static final Set<String> JOB_SORT_FIELDS = Set.of("updated_at", "job_name", "id");

    public IPage<FlinkJob> pageJobs(Page<FlinkJob> page) {
        return pageJobs(page, null, null, null, null, null, null, null, null);
    }

    public IPage<FlinkJob> pageJobs(
            Page<FlinkJob> page,
            String keyword,
            String jobName,
            String jobTags,
            String status,
            String jobType,
            String runtimeMode,
            String sortBy,
            String sortOrder) {
        return buildJobQuery(keyword, jobName, jobTags, status, jobType, runtimeMode, sortBy, sortOrder)
                .page(page);
    }

    public List<FlinkJob> listJobs(
            String keyword,
            String jobName,
            String jobTags,
            String status,
            String jobType,
            String runtimeMode,
            String sortBy,
            String sortOrder) {
        return buildJobQuery(keyword, jobName, jobTags, status, jobType, runtimeMode, sortBy, sortOrder)
                .list();
    }

    private com.baomidou.mybatisplus.extension.conditions.query.LambdaQueryChainWrapper<FlinkJob> buildJobQuery(
            String keyword,
            String jobName,
            String jobTags,
            String status,
            String jobType,
            String runtimeMode,
            String sortBy,
            String sortOrder) {
        String trimmedKeyword = StringUtils.hasText(keyword) ? keyword.trim() : null;
        String trimmedJobName = StringUtils.hasText(jobName) ? jobName.trim() : null;
        String trimmedJobTags = StringUtils.hasText(jobTags) ? jobTags.trim() : null;
        String[] statusValues = StringUtils.hasText(status) ? status.split(",") : new String[0];
        SortRequestParams sorting = SortRequestParams.of(sortBy, sortOrder, "updated_at", JOB_SORT_FIELDS);
        boolean ascending = sorting.isAscending();
        return this.lambdaQuery()
                .eq(FlinkJob::getTenantId, tenantAccessService.requireCurrentTenantId())
                .and(StringUtils.hasText(trimmedKeyword), wrapper -> wrapper
                        .like(FlinkJob::getJobName, trimmedKeyword)
                        .or()
                        .like(FlinkJob::getJobGroup, trimmedKeyword)
                        .or()
                        .like(FlinkJob::getFlinkJobId, trimmedKeyword)
                        .or()
                        .like(FlinkJob::getDescription, trimmedKeyword)
                        .or()
                        .like(FlinkJob::getJobTags, trimmedKeyword))
                .like(StringUtils.hasText(trimmedJobName), FlinkJob::getJobName, trimmedJobName)
                .like(StringUtils.hasText(trimmedJobTags), FlinkJob::getJobTags, trimmedJobTags)
                .in(statusValues.length > 0, FlinkJob::getStatus, (Object[]) statusValues)
                .eq(StringUtils.hasText(jobType), FlinkJob::getJobType, jobType)
                .eq(StringUtils.hasText(runtimeMode), FlinkJob::getRuntimeMode, runtimeMode)
                .orderByAsc(sorting.isSortBy("job_name") && ascending, FlinkJob::getJobName)
                .orderByDesc(sorting.isSortBy("job_name") && !ascending, FlinkJob::getJobName)
                .orderByAsc(sorting.isSortBy("id") && ascending, FlinkJob::getId)
                .orderByDesc(sorting.isSortBy("id") && !ascending, FlinkJob::getId)
                .orderByAsc(sorting.isSortBy("updated_at") && ascending, FlinkJob::getUpdatedAt)
                .orderByDesc(sorting.isSortBy("updated_at") && !ascending, FlinkJob::getUpdatedAt)
                .orderByDesc(FlinkJob::getId);
    }

    public FlinkJob getRequired(Long id) {
        FlinkJob job = lambdaQuery()
                .eq(FlinkJob::getId, id)
                .eq(FlinkJob::getTenantId, tenantAccessService.requireCurrentTenantId())
                .last("LIMIT 1")
                .one();
        if (job == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return job;
    }

    public FlinkJob getRequiredForTenant(Long id, Long tenantId) {
        FlinkJob job = lambdaQuery()
                .eq(FlinkJob::getId, id)
                .eq(FlinkJob::getTenantId, tenantId)
                .last("LIMIT 1")
                .one();
        if (job == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return job;
    }

    public FlinkK8sDiagnosticsResponse getK8sDiagnostics(Long id, Long executionId) {
        FlinkJob job = getRequired(id);
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        FlinkJobExecution execution = resolveExecutionForDiagnostics(job, executionId, tenantId);
        Long clusterId = resolveExecutionClusterId(execution, job.getClusterId());
        if (clusterId == null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "作业未绑定 Flink 运行时");
        }
        FlinkCluster cluster = flinkClusterService.getRequiredForTenant(clusterId, tenantId);
        if (!FlinkK8sMode.isApplication(cluster)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "当前作业不是 K8s Application 运行时");
        }
        String deploymentName = execution == null ? resolveK8sDeploymentName(job, null) : execution.getFlinkJobId();
        if (!StringUtils.hasText(deploymentName)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "未找到可诊断的 FlinkDeployment 名称，请先运行 K8s Application 作业");
        }
        return k8sOperatorApplicationSubmitter.diagnose(cluster, deploymentName, job.getId());
    }

    private FlinkJobExecution resolveExecutionForDiagnostics(FlinkJob job, Long executionId, Long tenantId) {
        if (executionId == null) {
            return null;
        }
        FlinkJobExecution execution = flinkJobExecutionService.getById(executionId);
        if (execution == null
                || !job.getId().equals(execution.getJobId())
                || !tenantId.equals(execution.getTenantId())) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "未找到作业执行记录");
        }
        return execution;
    }

    private Long resolveExecutionClusterId(FlinkJobExecution execution, Long fallbackClusterId) {
        if (execution == null || !StringUtils.hasText(execution.getSubmitPayload())) {
            return fallbackClusterId;
        }
        try {
            long clusterId = objectMapper.readTree(execution.getSubmitPayload()).path("clusterId").asLong(0);
            return clusterId > 0 ? clusterId : fallbackClusterId;
        } catch (Exception e) {
            log.warn("Failed to read clusterId from execution payload, executionId={}: {}", execution.getId(), e.getMessage());
            return fallbackClusterId;
        }
    }

    private String resolveK8sDeploymentName(FlinkJob job, Long executionId) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        if (executionId != null) {
            FlinkJobExecution execution = flinkJobExecutionService.getById(executionId);
            if (execution == null
                    || !job.getId().equals(execution.getJobId())
                    || !tenantId.equals(execution.getTenantId())) {
                throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "未找到作业执行记录");
            }
            return execution.getFlinkJobId();
        }
        if (StringUtils.hasText(job.getFlinkJobId())) {
            return job.getFlinkJobId();
        }
        return flinkJobExecutionService.listByJob(job.getId(), tenantId, 1).stream()
                .map(FlinkJobExecution::getFlinkJobId)
                .filter(StringUtils::hasText)
                .findFirst()
                .orElse(null);
    }

    /**
     * 同步 Flink 运行时中的作业运行状态到本地元数据库
     */
    public FlinkJob syncJobStatus(FlinkJob job) {
        return flinkJobStatusSyncService.syncJobStatus(job);
    }

    public FlinkJob syncJobStatusForTenant(FlinkJob job, Long tenantId) {
        return flinkJobStatusSyncService.syncJobStatusForTenant(job, tenantId);
    }

    public FlinkJob createJob(FlinkJob job) {
        normalizeJobDefinition(job);
        FlinkCluster cluster = flinkClusterService.getRequired(job.getClusterId());
        validateRuntimeCompatibility(job, cluster);
        job.setClusterId(cluster.getId());
        job.setTenantId(tenantAccessService.requireCurrentTenantId());
        job.setCreatedBy(tenantAccessService.requireCurrentUser().getId());
        job.setStatus(FlinkJobStatus.CREATED.value());
        job.setPublishStatus(PublishStatus.UNPUBLISHED.value());
        this.save(job);
        log.info("Flink job created: id={}, name={}, type={}", job.getId(), job.getJobName(), job.getJobType());
        return job;
    }

    static boolean isStartBlockedStatus(String status) {
        return FlinkJobStatus.isStartBlocked(status);
    }

    public void deleteJob(Long id) {
        FlinkJob job = getRequired(id);
        if (FlinkJobStatus.RUNNING.value().equals(job.getStatus())) {
            job = syncJobStatus(job);
        }
        if (FlinkJobStatus.RUNNING.value().equals(job.getStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "作业正在运行中，请先取消后再删除");
        }
        cleanupK8sResources(job);
        List<FlinkJobVersion> versions = flinkJobVersionMapper.selectList(new LambdaQueryWrapper<FlinkJobVersion>()
                .eq(FlinkJobVersion::getJobId, job.getId())
                .eq(FlinkJobVersion::getTenantId, job.getTenantId()));
        Long jobTenantId = job.getTenantId();
        versions.forEach(version -> imageRegistryConfigService.deletePublishedImage(
                jobTenantId, version.getImageUri(), version.getImageDigest()));
        flinkJobVersionMapper.delete(new LambdaQueryWrapper<FlinkJobVersion>()
                .eq(FlinkJobVersion::getJobId, job.getId())
                .eq(FlinkJobVersion::getTenantId, job.getTenantId()));
        removeById(id);
    }

    private void cleanupK8sResources(FlinkJob job) {
        java.util.Set<Long> clusterIds = new java.util.LinkedHashSet<>();
        if (job.getClusterId() != null) {
            clusterIds.add(job.getClusterId());
        }
        flinkJobExecutionService.lambdaQuery()
                .eq(FlinkJobExecution::getJobId, job.getId())
                .eq(FlinkJobExecution::getTenantId, job.getTenantId())
                .list()
                .forEach(execution -> {
                    Long clusterId = resolveExecutionClusterId(execution, null);
                    if (clusterId != null) {
                        clusterIds.add(clusterId);
                    }
                });
        for (Long clusterId : clusterIds) {
            FlinkCluster cluster = flinkClusterService.getRequiredForTenant(clusterId, job.getTenantId());
            if (FlinkK8sMode.isApplication(cluster)) {
                k8sOperatorApplicationSubmitter.deleteAllForJob(cluster, job.getId());
            }
        }
    }

    public void updateJob(Long id, FlinkJob nextJob) {
        FlinkJob existing = getRequired(id);
        if (FlinkJobStatus.RUNNING.value().equals(existing.getStatus())) {
            existing = syncJobStatus(existing);
        }
        if (isStartBlockedStatus(existing.getStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "作业当前状态为 " + existing.getStatus() + "，请先取消现有运行实例后再修改定义");
        }
        nextJob.setId(existing.getId());
        nextJob.setTenantId(existing.getTenantId());
        nextJob.setCreatedBy(existing.getCreatedBy());
        nextJob.setFlinkJobId(existing.getFlinkJobId());
        nextJob.setCurrentExecutionId(existing.getCurrentExecutionId());
        nextJob.setStatus(existing.getStatus());
        nextJob.setApplicationImage(existing.getApplicationImage());
        normalizeJobDefinition(nextJob);
        FlinkCluster cluster = flinkClusterService.getRequiredForTenant(nextJob.getClusterId(), existing.getTenantId());
        validateRuntimeCompatibility(nextJob, cluster);
        nextJob.setPublishStatus(flinkJobVersionService.resolvePublishStatusAfterUpdate(existing, nextJob));
        updateById(nextJob);
    }

    static void normalizeJobDefinition(FlinkJob job) {
        normalizeRuntimeModeForDefinition(job);
        String jobType = StringUtils.hasText(job.getJobType()) ? job.getJobType().trim().toUpperCase() : "SQL";
        String executionMode = StringUtils.hasText(job.getExecutionMode())
                ? job.getExecutionMode().trim().toLowerCase()
                : "standalone";
        String submitType = StringUtils.hasText(job.getSubmitType())
                ? job.getSubmitType().trim().toUpperCase()
                : "REST";

        if (!"SQL".equals(jobType) && !"JAR".equals(jobType)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "不支持的作业类型: " + jobType);
        }
        if (!"standalone".equals(executionMode) && !"k8s-application".equals(executionMode)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "不支持的部署模式: " + executionMode);
        }
        if ("k8s-application".equals(executionMode)) {
            if (!"K8S_APPLICATION".equals(submitType)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "K8s Application 只能使用 K8s Operator 提交通道");
            }
        } else if ("K8S_APPLICATION".equals(submitType)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Standalone Session 不能使用 K8s Operator 提交通道");
        } else if ("JAR".equals(jobType) && !"REST".equals(submitType)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Standalone JAR 作业只能使用 REST API 提交通道");
        } else if ("SQL".equals(jobType)
                && !"REST".equals(submitType)
                && !"SQL_GATEWAY".equals(submitType)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Standalone SQL 作业只能使用 REST API 或 SQL Gateway 提交通道");
        }

        job.setJobType(jobType);
        job.setExecutionMode(executionMode);
        job.setSubmitType(submitType);
    }

    static void validateRuntimeCompatibility(FlinkJob job, FlinkCluster cluster) {
        boolean jobUsesK8sApplication = "k8s-application".equalsIgnoreCase(job.getExecutionMode());
        boolean runtimeIsK8sApplication = FlinkK8sMode.isApplication(cluster);
        if (jobUsesK8sApplication != runtimeIsK8sApplication) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), jobUsesK8sApplication
                    ? "K8s Application 必须选择 Kubernetes Application 运行时"
                    : "Standalone Session 不能选择 Kubernetes Application 运行时");
        }
    }

    private static void normalizeRuntimeModeForDefinition(FlinkJob job) {
        if (!StringUtils.hasText(job.getRuntimeMode())) {
            job.setRuntimeMode("STREAMING");
            return;
        }
        if ("BATCH".equalsIgnoreCase(job.getRuntimeMode())) {
            job.setRuntimeMode("BATCH");
        } else {
            job.setRuntimeMode("STREAMING");
        }
    }

    public List<FlinkJobExecution> listExecutions(Long jobId) {
        FlinkJob job = getRequired(jobId);
        if (StringUtils.hasText(job.getFlinkJobId()) && job.getClusterId() != null) {
            syncJobStatus(job);
        }
        int retention = systemDefaultsService.jobExecutionRetention(job.getTenantId());
        List<FlinkJobExecution> executions = flinkJobExecutionService.listByJob(
                job.getId(),
                job.getTenantId(),
                retention
        );
        return flinkJobStatusSyncService.syncActiveExecutions(job, executions, retention);
    }

    private Long resolveDefaultClusterId(String clusterName, Long tenantId) {
        try {
            FlinkCluster cluster = flinkClusterService.lambdaQuery()
                    .eq(FlinkCluster::getClusterName, clusterName)
                    .and(q -> q.eq(FlinkCluster::getTenantId, tenantId).or().eq(FlinkCluster::getClusterScope, "PLATFORM"))
                    .last("LIMIT 1")
                    .one();
            return cluster != null ? cluster.getId() : null;
        } catch (Exception e) {
            return null;
        }
    }

    private java.sql.Connection getStreamParkConnection() throws java.sql.SQLException {
        if (streamParkProperties == null
                || !StringUtils.hasText(streamParkProperties.host())
                || !StringUtils.hasText(streamParkProperties.username())
                || !StringUtils.hasText(streamParkProperties.database())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "StreamPark 数据源未配置");
        }
        String url = String.format("jdbc:mysql://%s:%s/%s?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC",
                streamParkProperties.host(), streamParkProperties.port(), streamParkProperties.database());
        return java.sql.DriverManager.getConnection(url, streamParkProperties.username(), streamParkProperties.password());
    }

    @Transactional
    public FlinkJob migrateFromStreamPark(String jobName, Long clusterId) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        Long userId = tenantAccessService.requireCurrentUser().getId();

        SourceJob sourceJob = fetchStreamParkJob(jobName);
        if (sourceJob == null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "在 StreamPark 中未找到作业: " + jobName);
        }

        Long resolvedClusterId = clusterId;
        if (resolvedClusterId == null) {
            boolean isBatch = false;
            if (sourceJob.getTags() != null) {
                for (String t : sourceJob.getTags().split(",")) {
                    if ("batch".equalsIgnoreCase(t.trim())) {
                        isBatch = true;
                        break;
                    }
                }
            }
            if (isBatch) {
                resolvedClusterId = resolveDefaultClusterId("project1-flink2.2.1", tenantId);
            }
            if (resolvedClusterId == null) {
                resolvedClusterId = resolveDefaultClusterId("内置", tenantId);
            }
            if (resolvedClusterId == null) {
                List<FlinkCluster> clusters = flinkClusterService.lambdaQuery()
                        .eq(FlinkCluster::getTenantId, tenantId)
                        .last("LIMIT 1")
                        .list();
                if (!clusters.isEmpty()) {
                    resolvedClusterId = clusters.get(0).getId();
                } else {
                    throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "未找到可用的 Flink 运行时，请先配置 Flink 运行时");
                }
            }
        }

        FlinkJob existing = lambdaQuery()
                .eq(FlinkJob::getJobName, jobName)
                .eq(FlinkJob::getTenantId, tenantId)
                .last("LIMIT 1")
                .one();

        FlinkJob job = existing != null ? existing : new FlinkJob();
        job.setJobName(sourceJob.getJobName());
        job.setJobGroup(buildJobGroup(sourceJob.getJobName(), sourceJob.getTags()));
        job.setJobType(sourceJob.getDecodedSql().trim().isEmpty() ? "JAR" : "SQL");
        job.setRuntimeMode("STREAMING");
        job.setClusterId(resolvedClusterId);
        job.setContent(sourceJob.getDecodedSql());

        if ("SQL".equals(job.getJobType())) {
            job.setSubmitType("SQL_GATEWAY");
            job.setExecutionMode("standalone");
        } else {
            job.setSubmitType("REST");
            job.setExecutionMode("standalone");
        }

        job.setMainClass(sourceJob.getDecodedSql().trim().isEmpty() ? sourceJob.getMainClass() : "com.rayflow.flink.sqlrunner.RayFlowSqlRunner");
        job.setArgs(sourceJob.getArgs());
        job.setFlinkConfig(buildFlinkConfig(sourceJob));
        job.setParallelism(sourceJob.getParallelism() != null ? sourceJob.getParallelism() : 1);
        job.setDescription(sourceJob.getDescription());
        job.setJobTags(buildJobTags(sourceJob.getTags()));
        job.setTenantId(tenantId);

        if (existing == null) {
            job.setStatus(FlinkJobStatus.CREATED.value());
            job.setCreatedBy(userId);
            save(job);
        } else {
            updateById(job);
        }

        migrateVariablesForJob(sourceJob, tenantId);

        return job;
    }

    private SourceJob fetchStreamParkJob(String jobName) {
        String sql = "SELECT " +
                "  a.id AS source_id, " +
                "  a.job_type AS source_job_type, " +
                "  a.job_name, " +
                "  a.tags, " +
                "  a.description, " +
                "  COALESCE(NULLIF(a.total_task, 0), NULLIF(a.total_slot, 0), 1) AS parallelism, " +
                "  a.jar, " +
                "  a.main_class, " +
                "  s.sql AS encoded_sql, " +
                "  a.args, " +
                "  a.options, " +
                "  a.hot_params, " +
                "  a.dynamic_properties, " +
                "  a.dependency " +
                "FROM t_flink_app a " +
                "LEFT JOIN t_flink_effective e " +
                "  ON e.id = ( " +
                "    SELECT e2.id " +
                "    FROM t_flink_effective e2 " +
                "    WHERE e2.app_id = a.id AND e2.target_type = 2 " +
                "    ORDER BY e2.create_time DESC, e2.id DESC " +
                "    LIMIT 1 " +
                "  ) " +
                "LEFT JOIN t_flink_sql s ON s.id = e.target_id " +
                "WHERE a.job_name = ? LIMIT 1";

        try (java.sql.Connection conn = getStreamParkConnection();
             java.sql.PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setString(1, jobName);
            try (java.sql.ResultSet rs = ps.executeQuery()) {
                if (rs.next()) {
                    SourceJob job = new SourceJob();
                    job.setSourceId(rs.getInt("source_id"));
                    job.setSourceJobType(rs.getObject("source_job_type") != null ? rs.getInt("source_job_type") : null);
                    job.setJobName(rs.getString("job_name"));
                    job.setTags(rs.getString("tags"));
                    job.setDescription(rs.getString("description"));
                    job.setParallelism(rs.getInt("parallelism"));
                    job.setJar(rs.getString("jar"));
                    job.setMainClass(rs.getString("main_class"));
                    job.setSql(rs.getString("encoded_sql"));
                    job.setDecodedSql(decodeStreamParkSql(job.getSql()));
                    job.setArgs(rs.getString("args"));
                    job.setOptions(rs.getString("options"));
                    job.setHotParams(rs.getString("hot_params"));
                    job.setDynamicProperties(rs.getString("dynamic_properties"));
                    job.setDependency(rs.getString("dependency"));
                    return job;
                }
            }
        } catch (Exception e) {
            log.error("Failed to fetch job from StreamPark", e);
            throw new BusinessException(ResultCode.INTERNAL_ERROR.getCode(), "从 StreamPark 读取作业失败: " + e.getMessage());
        }
        return null;
    }

    private String buildJobGroup(String jobName, String tags) {
        String[] warehouseLayers = {"cdc", "ods", "dim", "dwd", "dws", "dwm", "ads"};
        String haystack = (jobName + "," + (tags != null ? tags : "")).toLowerCase();
        for (String layer : warehouseLayers) {
            java.util.regex.Pattern pattern = java.util.regex.Pattern.compile("(^|[^a-z0-9])" + layer + "([^a-z0-9]|$)");
            if (pattern.matcher(haystack).find()) {
                return layer;
            }
        }
        return "other";
    }

    private String buildJobTags(String tags) {
        if (tags == null || tags.trim().isEmpty()) {
            return "";
        }
        List<String> list = new ArrayList<>();
        for (String t : tags.split(",")) {
            String norm = t.trim();
            if (!norm.isEmpty() && !list.contains(norm)) {
                list.add(norm);
            }
        }
        return String.join(",", list);
    }

    private String buildFlinkConfig(SourceJob job) {
        Map<String, Object> config = new HashMap<>();
        try {
            if (job.getOptions() != null && !job.getOptions().trim().isEmpty()) {
                config.putAll(objectMapper.readValue(job.getOptions(), new TypeReference<Map<String, Object>>() {}));
            }
        } catch (Exception e) {
            config.put("streampark.options", job.getOptions());
        }
        try {
            if (job.getHotParams() != null && !job.getHotParams().trim().isEmpty()) {
                config.putAll(objectMapper.readValue(job.getHotParams(), new TypeReference<Map<String, Object>>() {}));
            }
        } catch (Exception e) {
            config.put("streampark.hot_params", job.getHotParams());
        }
        if (job.getDynamicProperties() != null && !job.getDynamicProperties().trim().isEmpty()) {
            for (String line : job.getDynamicProperties().split("\\r?\\n")) {
                String item = line.trim();
                if (item.isEmpty()) continue;
                if (item.startsWith("-D") && item.contains("=")) {
                    String[] parts = item.substring(2).split("=", 2);
                    if (parts.length == 2 && !parts[0].trim().isEmpty()) {
                        config.put(parts[0].trim(), parts[1].trim());
                    }
                } else {
                    config.put("streampark.dynamic_properties", job.getDynamicProperties());
                }
            }
        }
        if (!config.containsKey("pipeline.name")) {
            config.put("pipeline.name", job.getJobName());
        }
        try {
            return objectMapper.writerWithDefaultPrettyPrinter().writeValueAsString(config);
        } catch (Exception e) {
            return "{}";
        }
    }

    private void migrateVariablesForJob(SourceJob job, Long tenantId) {
        Set<String> names = new HashSet<>();
        String variableSources = (job.getDecodedSql() != null ? job.getDecodedSql() : "") + "\n" +
                (job.getArgs() != null ? job.getArgs() : "") + "\n" +
                (job.getOptions() != null ? job.getOptions() : "") + "\n" +
                (job.getHotParams() != null ? job.getHotParams() : "") + "\n" +
                (job.getDynamicProperties() != null ? job.getDynamicProperties() : "");

        java.util.regex.Pattern pattern = java.util.regex.Pattern.compile("\\$\\{([^}]+)}");
        java.util.regex.Matcher matcher = pattern.matcher(variableSources);
        while (matcher.find()) {
            String name = matcher.group(1).trim();
            if (!name.isEmpty()) {
                names.add(name);
            }
        }

        if (names.isEmpty()) {
            return;
        }

        List<SourceVariable> variables = fetchStreamParkVariables(names);
        if (variables.isEmpty()) {
            return;
        }

        for (SourceVariable variable : variables) {
            com.rayflow.server.model.entity.Variable existing = variableService.lambdaQuery()
                    .eq(com.rayflow.server.model.entity.Variable::getVariableName, variable.getVariableName())
                    .eq(com.rayflow.server.model.entity.Variable::getTenantId, tenantId)
                    .last("LIMIT 1")
                    .one();

            if (existing == null) {
                com.rayflow.server.model.entity.Variable v = new com.rayflow.server.model.entity.Variable();
                v.setVariableName(variable.getVariableName());
                v.setVariableValue(variable.getVariableValue());
                v.setDescription(variable.getDescription());
                v.setTenantId(tenantId);
                variableService.save(v);
            }
        }
    }

    private List<SourceVariable> fetchStreamParkVariables(Set<String> names) {
        List<SourceVariable> list = new ArrayList<>();
        if (names == null || names.isEmpty()) {
            return list;
        }
        StringBuilder placeholders = new StringBuilder();
        for (int i = 0; i < names.size(); i++) {
            placeholders.append("?").append(i == names.size() - 1 ? "" : ",");
        }
        String sql = "SELECT variable_code, variable_value, description " +
                "FROM t_variable WHERE variable_code IN (" + placeholders + ") " +
                "ORDER BY modify_time DESC, id DESC";

        try (java.sql.Connection conn = getStreamParkConnection();
             java.sql.PreparedStatement ps = conn.prepareStatement(sql)) {
            int idx = 1;
            for (String name : names) {
                ps.setString(idx++, name);
            }
            try (java.sql.ResultSet rs = ps.executeQuery()) {
                Set<String> seen = new HashSet<>();
                while (rs.next()) {
                    String code = rs.getString("variable_code");
                    if (code == null || seen.contains(code)) continue;
                    seen.add(code);
                    SourceVariable v = new SourceVariable();
                    v.setVariableName(code);
                    v.setVariableValue(rs.getString("variable_value"));
                    v.setDescription(rs.getString("description"));
                    list.add(v);
                }
            }
        } catch (Exception e) {
            log.warn("Failed to fetch variables from StreamPark", e);
        }
        return list;
    }

    private static String decodeStreamParkSql(String encoded) {
        if (encoded == null || encoded.isEmpty()) {
            return "";
        }
        try {
            byte[] raw = java.util.Base64.getDecoder().decode(encoded);
            java.util.zip.Inflater inflater = new java.util.zip.Inflater();
            inflater.setInput(raw);
            byte[] buffer = new byte[4096];
            java.io.ByteArrayOutputStream outputStream = new java.io.ByteArrayOutputStream();
            while (!inflater.finished()) {
                int count = inflater.inflate(buffer);
                if (count == 0 && inflater.needsInput()) {
                    break;
                }
                outputStream.write(buffer, 0, count);
            }
            inflater.end();
            return outputStream.toString("UTF-8");
        } catch (Exception e) {
            throw new RuntimeException("Failed to decode StreamPark SQL: " + e.getMessage(), e);
        }
    }

    @lombok.Data
    private static class SourceJob {
        private int sourceId;
        private Integer sourceJobType;
        private String jobName;
        private String tags;
        private String description;
        private Integer parallelism;
        private String jar;
        private String mainClass;
        private String sql;
        private String decodedSql;
        private String args;
        private String options;
        private String hotParams;
        private String dynamicProperties;
        private String dependency;
    }

    @lombok.Data
    private static class SourceVariable {
        private String variableName;
        private String variableValue;
        private String description;
    }
}
