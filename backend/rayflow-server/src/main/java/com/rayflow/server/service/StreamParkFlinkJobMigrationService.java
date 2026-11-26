package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.model.constants.BuiltinResourceNames;
import com.rayflow.server.model.constants.PaimonCdcActions;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJarResource;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.Variable;
import com.rayflow.server.model.request.flink.StreamParkMigrationRequest;
import com.rayflow.server.model.response.flink.StreamParkMigrationResultResponse;
import com.rayflow.server.model.enums.ResourceStatus;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.BeanUtils;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Service
@RequiredArgsConstructor
public class StreamParkFlinkJobMigrationService {

    private static final String PAIMON_ACTION_MAIN_CLASS = "org.apache.paimon.flink.action.FlinkActions";
    private static final Set<String> PAIMON_CATALOG_VARIABLES = Set.of("paimon-catalog", "paimon-prod-catalog");
    private static final String LEGACY_PAIMON_WAREHOUSE = "s3://lakedata/paimon";
    private static final String RAYFLOW_PAIMON_WAREHOUSE = "s3://lakedata/rayflow-paimon";
    private static final Pattern LEGACY_PAIMON_WAREHOUSE_URI =
            Pattern.compile(Pattern.quote(LEGACY_PAIMON_WAREHOUSE) + "(?=$|[/\\s'\";,])");
    private static final Pattern CREATE_CATALOG_PATTERN = Pattern.compile("(?is)\\bCREATE\\s+CATALOG\\s+(`([^`]+)`|\"([^\"]+)\"|([A-Za-z_][A-Za-z0-9_-]*))");
    private static final Pattern USE_CATALOG_PATTERN = Pattern.compile("(?is)\\bUSE\\s+CATALOG\\b");
    private static final String CDC_K8S_RUNTIME = "k8s-cdc";
    private static final Set<String> K8S_RESOURCE_CONFIG_KEYS = Set.of(
            "kubernetes.jobmanager.cpu.amount",
            "kubernetes.taskmanager.cpu.amount",
            "jobmanager.memory.process.size",
            "taskmanager.memory.process.size",
            "taskmanager.numberOfTaskSlots",
            "parallelism.default");
    private static final Set<String> K8S_RUNTIME_STORAGE_CONFIG_KEYS = Set.of(
            "execution.checkpointing.dir",
            "execution.checkpointing.savepoint-dir");
    /** These values are represented by RayFlow's job fields, not raw Flink config. */
    private static final Set<String> PLATFORM_CONTROLLED_CONFIG_KEYS = Set.of(
            "pipeline.name",
            "execution.runtime-mode");
    private static final Set<String> STANDALONE_CONTROLLED_CONFIG_KEYS = Set.of(
            "pipeline.name",
            "execution.runtime-mode",
            "parallelism.default",
            "taskmanager.numberOfTaskSlots");
    private static final Map<String, String> PLATFORM_DEPENDENCY_VERSIONS = platformDependencyVersions();

    private static Map<String, String> platformDependencyVersions() {
        Map<String, String> versions = new HashMap<>();
        versions.put(BuiltinResourceNames.PAIMON_ACTION_JAR_RESOURCE, BuiltinResourceNames.PAIMON_ACTION_JAR_VERSION);
        versions.put(BuiltinResourceNames.PAIMON_FLINK_JAR_RESOURCE, BuiltinResourceNames.PAIMON_FLINK_JAR_VERSION);
        versions.put(BuiltinResourceNames.PAIMON_S3_JAR_RESOURCE, BuiltinResourceNames.PAIMON_S3_JAR_VERSION);
        versions.put(BuiltinResourceNames.PAIMON_FLINK_CDC_JAR_RESOURCE, BuiltinResourceNames.PAIMON_FLINK_CDC_JAR_VERSION);
        versions.put(BuiltinResourceNames.MYSQL_CDC_JAR_RESOURCE, BuiltinResourceNames.FLINK_CDC_JAR_VERSION);
        versions.put(BuiltinResourceNames.POSTGRES_CDC_JAR_RESOURCE, BuiltinResourceNames.FLINK_CDC_JAR_VERSION);
        versions.put(BuiltinResourceNames.MONGODB_CDC_JAR_RESOURCE, BuiltinResourceNames.FLINK_CDC_JAR_VERSION);
        versions.put(BuiltinResourceNames.SQLSERVER_CDC_JAR_RESOURCE, BuiltinResourceNames.FLINK_CDC_JAR_VERSION);
        versions.put(BuiltinResourceNames.KAFKA_CONNECTOR_JAR_RESOURCE, BuiltinResourceNames.KAFKA_CONNECTOR_JAR_VERSION);
        versions.put(BuiltinResourceNames.MYSQL_DRIVER_JAR_RESOURCE, BuiltinResourceNames.MYSQL_DRIVER_JAR_VERSION);
        versions.put(BuiltinResourceNames.FLINK_HADOOP_JAR_RESOURCE, BuiltinResourceNames.FLINK_HADOOP_JAR_VERSION);
        return versions;
    }

    private final JobMapper jobMapper;
    private final JobService jobService;
    private final FlinkClusterService flinkClusterService;
    private final TenantAccessService tenantAccessService;
    private final VariableService variableService;
    private final StreamParkSourceRepository streamParkSourceRepository;
    private final ObjectMapper objectMapper;
    private final FlinkJarResourceService flinkJarResourceService;
    private final BuiltinPluginService pluginService;
    private final StreamParkMigrationSourceService migrationSourceService;

    @Transactional
    public StreamParkMigrationResultResponse migrate(StreamParkMigrationRequest request) {
        return planMigration(request, false);
    }

    @Transactional(readOnly = true)
    public StreamParkMigrationResultResponse preview(StreamParkMigrationRequest request) {
        return planMigration(request, true);
    }

    private StreamParkMigrationResultResponse planMigration(StreamParkMigrationRequest request, boolean preview) {
        pluginService.requireInstalled(BuiltinPluginService.STREAMPARK_MIGRATION);
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        StreamParkSourceRepository.ConnectionDetails connection = migrationSourceService.requiredConnectionDetails();
        List<String> requested = request.getJobNames().stream()
                .filter(StringUtils::hasText)
                .map(String::trim)
                .distinct()
                .toList();
        if (requested.isEmpty()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "请选择要迁移的作业");
        }
        Map<String, StreamParkSourceRepository.SourceJob> sourceJobs = new LinkedHashMap<>();
        streamParkSourceRepository.fetchJobsByNames(connection, requested)
                .forEach(job -> sourceJobs.put(job.getJobName(), job));
        List<String> missing = requested.stream().filter(name -> !sourceJobs.containsKey(name)).toList();
        if (!missing.isEmpty()) {
            String names = String.join("、", missing.stream().limit(10).toList());
            String suffix = missing.size() > 10 ? " 等 " + missing.size() + " 个" : "";
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "在 StreamPark 中未找到作业: " + names + suffix);
        }
        boolean rewriteWarehouse = !Boolean.FALSE.equals(request.getRewriteLegacyWarehouse());
        List<MigrationTarget> targets = requested.stream()
                .map(jobName -> migrationTarget(sourceJobs.get(jobName), request, tenantId, preview))
                .toList();
        if (!preview) {
            Set<String> variableNames = new LinkedHashSet<>();
            sourceJobs.values().forEach(job -> variableNames.addAll(extractVariableNames(job)));
            migrateVariables(variableNames, tenantId, connection, rewriteWarehouse);
            for (MigrationTarget target : targets) {
                Job job = convert(target, rewriteWarehouse);
                if (target.existing() == null) {
                    jobService.createJob(job);
                } else {
                    jobService.updateJob(target.existing().getId(), job);
                }
            }
        }
        return StreamParkMigrationResultResponse.builder()
                .migratedCount(preview ? 0 : requested.size())
                .jobNames(requested)
                .targets(targets.stream().map(target -> new StreamParkMigrationResultResponse.StreamParkMigrationTarget(
                        target.source().getJobName(), target.cluster().getId(), target.cluster().getClusterName(),
                        target.existing() != null)).toList())
                .legacyWarehouseSource(LEGACY_PAIMON_WAREHOUSE)
                .legacyWarehouseTarget(RAYFLOW_PAIMON_WAREHOUSE)
                .build();
    }

    private MigrationTarget migrationTarget(StreamParkSourceRepository.SourceJob source, StreamParkMigrationRequest request,
                                            Long tenantId, boolean preview) {
        String jobName = source.getJobName();
        var query = new LambdaQueryWrapper<Job>().eq(Job::getJobName, jobName).eq(Job::getTenantId, tenantId);
        Job existing = jobMapper.selectOne(query.last(preview ? "LIMIT 1" : "LIMIT 1 FOR UPDATE"));
        if (!preview && existing != null && request.getOverwriteJobNames() != null
                && !request.getOverwriteJobNames().contains(jobName)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "同名作业已存在，请预览并确认覆盖：" + jobName);
        }
        Long clusterId = request.getTargetClusterIds() == null ? null : request.getTargetClusterIds().get(jobName);
        if (clusterId == null) clusterId = request.getClusterId();
        return new MigrationTarget(source, resolveCluster(source, clusterId, tenantId), existing);
    }

    private Job convert(MigrationTarget target, boolean rewriteWarehouse) {
        var sourceJob = target.source();
        var cluster = target.cluster();
        var existing = target.existing();
        Job job = new Job();
        if (existing != null) BeanUtils.copyProperties(existing, job);
        String decodedSql = sourceJob.getDecodedSql();
        boolean sqlJob = StringUtils.hasText(decodedSql);
        boolean cdcRuntimeJob = isCdcRuntimeJob(sourceJob);
        boolean k8sApplicationRuntime = FlinkK8sMode.isApplication(cluster);
        job.setJobName(sourceJob.getJobName());
        job.setJobGroup(buildJobGroup(sourceJob.getJobName(), sourceJob.getTags()));
        job.setJobType(sqlJob ? "SQL" : "JAR");
        job.setRuntimeMode(cdcRuntimeJob ? "STREAMING" : (isBatchJob(sourceJob) ? "BATCH" : "STREAMING"));
        job.setClusterId(cluster.getId());
        job.setContent(decodedSql);
        job.setSubmitType(k8sApplicationRuntime ? "K8S_APPLICATION" : (sqlJob ? "SQL_GATEWAY" : "REST"));
        job.setExecutionMode(k8sApplicationRuntime ? "k8s-application"
                : FlinkK8sMode.isSession(cluster) ? "k8s-session" : "standalone");
        job.setMainClass(sqlJob ? "com.rayflow.flink.sqlrunner.RayFlowSqlRunner" : sourceJob.getMainClass());
        job.setArgs(rewriteWarehouse ? normalizePaimonActionArgs(sourceJob.getMainClass(), sourceJob.getArgs())
                : sourceJob.getArgs());
        if (!sqlJob && PAIMON_ACTION_MAIN_CLASS.equals(normalizeText(sourceJob.getMainClass()))) {
            job.setJarUri(requirePlatformResource(
                    BuiltinResourceNames.PAIMON_ACTION_JAR_RESOURCE,
                    BuiltinResourceNames.PAIMON_ACTION_JAR_VERSION).getStorageUri());
        }
        Map<String, Object> flinkConfig = buildFlinkConfig(sourceJob);
        Integer configuredParallelism = extractConfiguredParallelism(sourceJob);
        job.setParallelism(sourceJob.getParallelism() != null
                ? sourceJob.getParallelism()
                : (configuredParallelism != null ? configuredParallelism : 1));
        if (k8sApplicationRuntime) {
            applyK8sResourceOverrides(job, flinkConfig);
            K8S_RESOURCE_CONFIG_KEYS.forEach(flinkConfig::remove);
            K8S_RUNTIME_STORAGE_CONFIG_KEYS.forEach(flinkConfig::remove);
            flinkConfig.remove("kubernetes.service-account");
        } else {
            job.setJobManagerMemory(null);
            job.setJobManagerCpu(null);
            job.setTaskManagerMemory(null);
            job.setTaskManagerCpu(null);
            job.setTaskSlots(null);
            removeStandaloneControlledConfig(flinkConfig);
        }
        job.setFlinkConfig(writeFlinkConfig(flinkConfig));
        job.setDependencyRefs(resolveDependencyRefsForMigration(sourceJob, sqlJob, job.getDependencyRefs()));
        job.setDescription(sourceJob.getDescription());
        job.setJobTags(buildJobTags(sourceJob.getTags()));
        job.setAlertChannelId(null);
        job.setAlertRule(null);
        return job;
    }

    String resolveDependencyRefsForMigration(
            StreamParkSourceRepository.SourceJob sourceJob,
            boolean sqlJob,
            String existingDependencyRefs) {
        boolean paimonAction = !sqlJob
                && PAIMON_ACTION_MAIN_CLASS.equals(normalizeText(sourceJob.getMainClass()));
        Set<String> desiredResourceNames = sqlJob
                ? inferSqlDependencyNames(normalizeText(sourceJob.getDecodedSql()) + "\n"
                        + normalizeText(sourceJob.getDependency()) + "\n"
                        + normalizeText(sourceJob.getSqlDependency()))
                : new LinkedHashSet<>();
        if (!sqlJob && !paimonAction) {
            return existingDependencyRefs;
        }

        Map<String, FlinkJarResource> platformResources = loadPlatformDependencyResources();
        Set<String> dependencyRefs = new LinkedHashSet<>();
        if (StringUtils.hasText(existingDependencyRefs)) {
            for (String dependencyRef : existingDependencyRefs.split(",")) {
                String normalized = dependencyRef.trim();
                if (!normalized.isEmpty()) {
                    dependencyRefs.add(normalized);
                }
            }
        }
        platformResources.values().stream()
                .map(FlinkJarResource::getId)
                .map(String::valueOf)
                .forEach(dependencyRefs::remove);

        if (sqlJob) {
            desiredResourceNames.forEach(name -> dependencyRefs.add(String.valueOf(
                    requirePlatformResource(platformResources, name).getId())));
            return String.join(",", dependencyRefs);
        }

        desiredResourceNames.add(BuiltinResourceNames.PAIMON_FLINK_JAR_RESOURCE);
        desiredResourceNames.add(BuiltinResourceNames.PAIMON_S3_JAR_RESOURCE);
        String args = normalizeText(sourceJob.getArgs());
        PaimonCdcActions.ConnectorDependency connector = PaimonCdcActions.resolve(args);
        if (connector == null && PaimonCdcActions.looksLikeCdcAction(args)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "不支持的 Paimon CDC Action: " + PaimonCdcActions.actionName(args));
        }
        if (connector != null) {
            desiredResourceNames.add(BuiltinResourceNames.PAIMON_FLINK_CDC_JAR_RESOURCE);
            desiredResourceNames.add(connector.resourceName());
            if (connector.mysqlDriverRequired()) {
                desiredResourceNames.add(BuiltinResourceNames.MYSQL_DRIVER_JAR_RESOURCE);
            }
        }
        desiredResourceNames.forEach(name -> dependencyRefs.add(String.valueOf(
                requirePlatformResource(platformResources, name).getId())));
        return String.join(",", dependencyRefs);
    }

    static Set<String> inferSqlDependencyNames(String sql) {
        String normalized = normalizeText(sql).toLowerCase(java.util.Locale.ROOT);
        Set<String> names = new LinkedHashSet<>();
        if (normalized.contains("paimon")) {
            names.add(BuiltinResourceNames.PAIMON_FLINK_JAR_RESOURCE);
            names.add(BuiltinResourceNames.PAIMON_S3_JAR_RESOURCE);
            names.add(BuiltinResourceNames.FLINK_HADOOP_JAR_RESOURCE);
        }
        addSqlConnectorDependency(normalized, "mysql-cdc", BuiltinResourceNames.MYSQL_CDC_JAR_RESOURCE, names);
        if (names.contains(BuiltinResourceNames.MYSQL_CDC_JAR_RESOURCE)) {
            names.add(BuiltinResourceNames.MYSQL_DRIVER_JAR_RESOURCE);
        }
        addSqlConnectorDependency(normalized, "postgres-cdc", BuiltinResourceNames.POSTGRES_CDC_JAR_RESOURCE, names);
        addSqlConnectorDependency(normalized, "mongodb-cdc", BuiltinResourceNames.MONGODB_CDC_JAR_RESOURCE, names);
        addSqlConnectorDependency(normalized, "sqlserver-cdc", BuiltinResourceNames.SQLSERVER_CDC_JAR_RESOURCE, names);
        if (normalized.contains("'kafka'") || normalized.contains("\"kafka\"")
                || normalized.contains("upsert-kafka")
                || normalized.contains("flink-sql-connector-kafka")
                || normalized.contains("connector-kafka")) {
            names.add(BuiltinResourceNames.KAFKA_CONNECTOR_JAR_RESOURCE);
        }
        return names;
    }

    private static void addSqlConnectorDependency(
            String normalizedSql, String connector, String resourceName, Set<String> names) {
        if (normalizedSql.contains(connector)) {
            names.add(resourceName);
        }
    }

    private Map<String, FlinkJarResource> loadPlatformDependencyResources() {
        Map<String, FlinkJarResource> resources = new HashMap<>();
        for (FlinkJarResource resource : flinkJarResourceService.list(
                new LambdaQueryWrapper<FlinkJarResource>()
                        .eq(FlinkJarResource::getResourceScope, "PLATFORM")
                        .eq(FlinkJarResource::getStatus, ResourceStatus.ACTIVE.value())
                        .in(FlinkJarResource::getResourceName, PLATFORM_DEPENDENCY_VERSIONS.keySet()))) {
            if (Objects.equals(PLATFORM_DEPENDENCY_VERSIONS.get(resource.getResourceName()), resource.getResourceVersion())) {
                resources.put(resource.getResourceName(), resource);
            }
        }
        return resources;
    }

    private FlinkJarResource requirePlatformResource(
            Map<String, FlinkJarResource> resources, String resourceName) {
        FlinkJarResource resource = resources.get(resourceName);
        if (resource == null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "平台 JAR 资源不存在或未启用: " + resourceName + ":"
                            + PLATFORM_DEPENDENCY_VERSIONS.get(resourceName));
        }
        return resource;
    }

    private FlinkJarResource requirePlatformResource(String resourceName, String resourceVersion) {
        FlinkJarResource resource = findPlatformResource(resourceName, resourceVersion);
        if (resource == null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "平台 JAR 资源不存在或未启用: " + resourceName + ":" + resourceVersion);
        }
        return resource;
    }

    private FlinkJarResource findPlatformResource(String resourceName, String resourceVersion) {
        return flinkJarResourceService.getOne(
                new LambdaQueryWrapper<FlinkJarResource>()
                        .eq(FlinkJarResource::getResourceScope, "PLATFORM")
                        .eq(FlinkJarResource::getResourceName, resourceName)
                        .eq(FlinkJarResource::getResourceVersion, resourceVersion)
                        .eq(FlinkJarResource::getStatus, ResourceStatus.ACTIVE.value())
                        .last("LIMIT 1"));
    }

    static String normalizePaimonActionArgs(String mainClass, String args) {
        if (!PAIMON_ACTION_MAIN_CLASS.equals(normalizeText(mainClass)) || args == null) {
            return args;
        }
        return LEGACY_PAIMON_WAREHOUSE_URI.matcher(args).replaceAll(RAYFLOW_PAIMON_WAREHOUSE);
    }

    private static String normalizeText(String value) {
        return value == null ? "" : value.trim();
    }

    private FlinkCluster resolveCluster(StreamParkSourceRepository.SourceJob sourceJob, Long requestedClusterId, Long tenantId) {
        if (requestedClusterId != null) {
            return flinkClusterService.getRequiredForTenant(requestedClusterId, tenantId);
        }
        if (isCdcRuntimeJob(sourceJob)) {
            FlinkCluster named = resolveDefaultCluster(CDC_K8S_RUNTIME, tenantId);
            if (named != null) return named;
            FlinkCluster candidate = flinkClusterService.lambdaQuery()
                    .eq(FlinkCluster::getClusterType, "kubernetes")
                    .eq(FlinkCluster::getDeploymentMode, "application")
                    .and(q -> q.eq(FlinkCluster::getTenantId, tenantId).or().eq(FlinkCluster::getClusterScope, "PLATFORM"))
                    .orderByAsc(FlinkCluster::getId)
                    .last("LIMIT 1")
                    .one();
            if (candidate != null) return candidate;
        }
        if (isBatchJob(sourceJob)) {
            FlinkCluster standalone = resolveDefaultCluster("standalone", tenantId);
            if (standalone != null) return standalone;
        }
        FlinkCluster builtin = resolveDefaultCluster(BuiltinResourceNames.FLINK_RUNTIME, tenantId);
        if (builtin != null) return builtin;
        FlinkCluster fallback = flinkClusterService.lambdaQuery()
                .eq(FlinkCluster::getTenantId, tenantId)
                .orderByAsc(FlinkCluster::getId)
                .last("LIMIT 1")
                .one();
        if (fallback == null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "未找到可用的 Flink 运行时，请先配置 Flink 运行时");
        }
        return fallback;
    }

    private FlinkCluster resolveDefaultCluster(String clusterName, Long tenantId) {
        return flinkClusterService.lambdaQuery()
                .eq(FlinkCluster::getClusterName, clusterName)
                .and(q -> q.eq(FlinkCluster::getTenantId, tenantId).or().eq(FlinkCluster::getClusterScope, "PLATFORM"))
                .orderByAsc(FlinkCluster::getId)
                .last("LIMIT 1")
                .one();
    }

    boolean isBatchJob(StreamParkSourceRepository.SourceJob sourceJob) {
        if (!StringUtils.hasText(sourceJob.getTags())) {
            return false;
        }
        for (String tag : sourceJob.getTags().split(",")) {
            if ("batch".equalsIgnoreCase(tag.trim())) {
                return true;
            }
        }
        return false;
    }

    boolean isCdcRuntimeJob(StreamParkSourceRepository.SourceJob sourceJob) {
        return isPaimonCdcActionJob(sourceJob)
                || hasTag(sourceJob.getTags(), "cdc")
                || "cdc".equals(buildJobGroup(sourceJob.getJobName(), sourceJob.getTags()));
    }

    boolean hasTag(String tags, String expectedTag) {
        if (!StringUtils.hasText(tags)) {
            return false;
        }
        for (String tag : tags.split(",")) {
            if (expectedTag.equalsIgnoreCase(tag.trim())) {
                return true;
            }
        }
        return false;
    }

    private String buildJobGroup(String jobName, String tags) {
        String[] warehouseLayers = {"cdc", "ods", "dim", "dwd", "dws", "dwm", "ads"};
        String haystack = (jobName + "," + (tags != null ? tags : "")).toLowerCase();
        for (String layer : warehouseLayers) {
            if (java.util.regex.Pattern.compile("(^|[^a-z0-9])" + layer + "([^a-z0-9]|$)").matcher(haystack).find()) {
                return layer;
            }
        }
        return "other";
    }

    private String buildJobTags(String tags) {
        if (!StringUtils.hasText(tags)) {
            return "";
        }
        List<String> list = new ArrayList<>();
        for (String tag : tags.split(",")) {
            String normalized = tag.trim();
            if (!normalized.isEmpty() && !list.contains(normalized)) {
                list.add(normalized);
            }
        }
        return String.join(",", list);
    }

    private Map<String, Object> buildFlinkConfig(StreamParkSourceRepository.SourceJob job) {
        Map<String, Object> config = new HashMap<>();
        mergeJsonConfig(config, job.getOptions(), "streampark.options");
        mergeJsonConfig(config, job.getHotParams(), "streampark.hot_params");
        mergeDynamicProperties(config, job.getDynamicProperties());
        removePlatformControlledConfig(config);
        return config;
    }

    private Integer extractConfiguredParallelism(StreamParkSourceRepository.SourceJob job) {
        Map<String, Object> config = new HashMap<>();
        mergeJsonConfig(config, job.getOptions(), "streampark.options");
        mergeJsonConfig(config, job.getHotParams(), "streampark.hot_params");
        mergeDynamicProperties(config, job.getDynamicProperties());
        return positiveInteger(config.get("parallelism.default"));
    }

    static void removePlatformControlledConfig(Map<String, Object> config) {
        config.keySet().removeIf(key -> PLATFORM_CONTROLLED_CONFIG_KEYS.stream()
                .anyMatch(controlledKey -> controlledKey.equalsIgnoreCase(key)));
    }

    static void removeStandaloneControlledConfig(Map<String, Object> config) {
        config.keySet().removeIf(key -> STANDALONE_CONTROLLED_CONFIG_KEYS.stream()
                .anyMatch(controlledKey -> controlledKey.equalsIgnoreCase(key)));
    }

    private String writeFlinkConfig(Map<String, Object> config) {
        try {
            return objectMapper.writerWithDefaultPrettyPrinter().writeValueAsString(config);
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "StreamPark 作业配置序列化失败");
        }
    }

    static void applyK8sResourceOverrides(Job job, Map<String, Object> config) {
        String jobManagerMemory = KubernetesResourceSpecPolicy.normalizeMemoryQuantity(
                config.get("jobmanager.memory.process.size"), "StreamPark K8s 内存配置");
        Double jobManagerCpu = positiveNumber(config.get("kubernetes.jobmanager.cpu.amount"));
        String taskManagerMemory = KubernetesResourceSpecPolicy.normalizeMemoryQuantity(
                config.get("taskmanager.memory.process.size"), "StreamPark K8s 内存配置");
        Double taskManagerCpu = positiveNumber(config.get("kubernetes.taskmanager.cpu.amount"));
        Integer taskSlots = positiveInteger(config.get("taskmanager.numberOfTaskSlots"));
        Integer parallelism = positiveInteger(config.get("parallelism.default"));
        requireValidResource(config, "jobmanager.memory.process.size", jobManagerMemory);
        requireValidResource(config, "kubernetes.jobmanager.cpu.amount", jobManagerCpu);
        requireValidResource(config, "taskmanager.memory.process.size", taskManagerMemory);
        requireValidResource(config, "kubernetes.taskmanager.cpu.amount", taskManagerCpu);
        requireValidResource(config, "taskmanager.numberOfTaskSlots", taskSlots);
        requireValidResource(config, "parallelism.default", parallelism);
        job.setJobManagerMemory(jobManagerMemory);
        job.setJobManagerCpu(jobManagerCpu);
        job.setTaskManagerMemory(taskManagerMemory);
        job.setTaskManagerCpu(taskManagerCpu);
        job.setTaskSlots(taskSlots);
        if (parallelism != null) {
            job.setParallelism(parallelism);
        }
    }

    private static void requireValidResource(Map<String, Object> config, String key, Object parsed) {
        if (config.containsKey(key) && parsed == null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "StreamPark K8s 资源配置不合法: " + key);
        }
    }

    private static Double positiveNumber(Object value) {
        if (value == null) {
            return null;
        }
        try {
            double parsed = Double.parseDouble(String.valueOf(value).trim());
            return Double.isFinite(parsed) && parsed > 0 ? parsed : null;
        } catch (NumberFormatException exception) {
            return null;
        }
    }

    private static Integer positiveInteger(Object value) {
        Double parsed = positiveNumber(value);
        return parsed != null && parsed == Math.rint(parsed) ? parsed.intValue() : null;
    }

    static boolean isPaimonCdcActionJob(StreamParkSourceRepository.SourceJob sourceJob) {
        return PAIMON_ACTION_MAIN_CLASS.equals(normalizeText(sourceJob.getMainClass()))
                && PaimonCdcActions.resolve(normalizeText(sourceJob.getArgs())) != null;
    }

    private void mergeJsonConfig(Map<String, Object> config, String json, String fallbackKey) {
        if (!StringUtils.hasText(json)) {
            return;
        }
        try {
            config.putAll(objectMapper.readValue(json, new TypeReference<Map<String, Object>>() {}));
        } catch (Exception e) {
            config.put(fallbackKey, json);
        }
    }

    private void mergeDynamicProperties(Map<String, Object> config, String dynamicProperties) {
        if (!StringUtils.hasText(dynamicProperties)) {
            return;
        }
        for (String line : dynamicProperties.split("\\r?\\n")) {
            String item = line.trim();
            if (item.isEmpty()) {
                continue;
            }
            if (item.startsWith("-D") && item.contains("=")) {
                String[] parts = item.substring(2).split("=", 2);
                if (parts.length == 2 && !parts[0].trim().isEmpty()) {
                    config.put(parts[0].trim(), parts[1].trim());
                }
            } else {
                config.put("streampark.dynamic_properties", dynamicProperties);
            }
        }
    }

    private void migrateVariables(
            Set<String> names,
            Long tenantId,
            StreamParkSourceRepository.ConnectionDetails connection,
            boolean rewriteWarehouse) {
        if (names.isEmpty()) {
            return;
        }
        for (StreamParkSourceRepository.SourceVariable variable : streamParkSourceRepository.fetchVariables(connection, names)) {
            Variable existing = variableService.lambdaQuery()
                    .eq(Variable::getVariableName, variable.getVariableName())
                    .eq(Variable::getTenantId, tenantId)
                    .last("LIMIT 1")
                    .one();
            String variableValue = normalizeMigratedVariableValue(
                    variable.getVariableName(), variable.getVariableValue(), rewriteWarehouse);
            if (existing == null) {
                Variable target = new Variable();
                target.setVariableName(variable.getVariableName());
                target.setVariableValue(variableValue);
                target.setDescription(variable.getDescription());
                target.setTenantId(tenantId);
                variableService.save(target);
            } else {
                existing.setVariableValue(variableValue);
                existing.setDescription(variable.getDescription());
                variableService.updateById(existing);
            }
        }
    }

    static String normalizeMigratedVariableValue(String variableName, String variableValue, boolean rewriteWarehouse) {
        if (!PAIMON_CATALOG_VARIABLES.contains(variableName) || variableValue == null) {
            return variableValue;
        }
        String normalized = rewriteWarehouse
                ? LEGACY_PAIMON_WAREHOUSE_URI.matcher(variableValue).replaceAll(RAYFLOW_PAIMON_WAREHOUSE) : variableValue;
        if (USE_CATALOG_PATTERN.matcher(normalized).find()) {
            return normalized;
        }
        Matcher matcher = CREATE_CATALOG_PATTERN.matcher(normalized);
        if (!matcher.find()) {
            return normalized;
        }
        String catalogName = firstText(matcher.group(2), matcher.group(3), matcher.group(4));
        if (!StringUtils.hasText(catalogName)) {
            return normalized;
        }
        return normalized.stripTrailing() + "\n\nUSE CATALOG `" + catalogName + "`;";
    }

    private static String firstText(String... values) {
        for (String value : values) {
            if (StringUtils.hasText(value)) {
                return value.trim();
            }
        }
        return null;
    }

    private Set<String> extractVariableNames(StreamParkSourceRepository.SourceJob job) {
        Set<String> names = new HashSet<>();
        String variableSources = (job.getDecodedSql() != null ? job.getDecodedSql() : "") + "\n"
                + (job.getArgs() != null ? job.getArgs() : "") + "\n"
                + (job.getOptions() != null ? job.getOptions() : "") + "\n"
                + (job.getHotParams() != null ? job.getHotParams() : "") + "\n"
                + (job.getDynamicProperties() != null ? job.getDynamicProperties() : "");
        java.util.regex.Matcher matcher = java.util.regex.Pattern.compile("\\$\\{([^}]+)}").matcher(variableSources);
        while (matcher.find()) {
            String name = matcher.group(1).trim();
            if (!name.isEmpty()) {
                names.add(name);
            }
        }
        return names;
    }

    private record MigrationTarget(StreamParkSourceRepository.SourceJob source, FlinkCluster cluster, Job existing) {}
}
