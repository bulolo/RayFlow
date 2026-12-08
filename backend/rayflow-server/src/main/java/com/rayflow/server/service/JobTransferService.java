package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.DataSourceConnection;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJarResource;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.NotificationChannel;
import com.rayflow.server.model.entity.ServerConnection;
import com.rayflow.server.model.entity.StarRocksConnection;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.enums.FlinkJarLoadTarget;
import com.rayflow.server.model.enums.ResourceStatus;
import com.rayflow.server.model.request.job.JobCopyRequest;
import com.rayflow.server.model.response.job.JobExportDocument;
import com.rayflow.server.model.response.job.JobImportResponse;
import com.rayflow.server.model.response.job.JobImportValidationResponse;
import com.rayflow.server.model.response.job.JobResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;

@Service
@RequiredArgsConstructor
public class JobTransferService {

    public static final int SCHEMA_VERSION = 3;
    public static final String DOCUMENT_KIND = "RayFlowFlinkJobs";

    private final JobService jobService;
    private final FlinkClusterService flinkClusterService;
    private final FlinkJarResourceService flinkJarResourceService;
    private final NotificationChannelService notificationChannelService;
    private final ServerConnectionService serverConnectionService;
    private final StarRocksConnectionService starRocksConnectionService;
    private final TenantAccessService tenantAccessService;
    @jakarta.annotation.Resource
    private DataSourceConnectionService dataSourceConnectionService;

    @Transactional
    public Job copy(Long id, JobCopyRequest request) {
        Job source = jobService.getRequired(id);
        Job copy = copyDefinition(source);
        String requestedName = request == null ? null : request.getJobName();
        copy.setJobName(nextAvailableName(StringUtils.hasText(requestedName)
                ? requestedName.trim()
                : source.getJobName() + "-copy"));
        if (request != null && request.getJobGroup() != null) {
            copy.setJobGroup(request.getJobGroup());
        }
        if (request != null && request.getJobTags() != null) {
            copy.setJobTags(request.getJobTags());
        }
        return jobService.createJob(copy);
    }

    public JobExportDocument exportJobs(List<Long> ids) {
        if (ids == null || ids.isEmpty()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "请选择要导出的作业");
        }
        return exportDefinitions(jobService.listDefinitionsRequired(ids));
    }

    private JobExportDocument exportDefinitions(List<Job> jobs) {
        Tenant tenant = tenantAccessService.requireCurrentTenant();
        List<FlinkCluster> clusters = flinkClusterService.listCurrentTenantClusters();
        List<FlinkJarResource> resources = flinkJarResourceService.listCurrentTenantResources();
        List<NotificationChannel> channels = notificationChannelService.listCurrentTenantChannelEntities();
        List<ServerConnection> servers = serverConnectionService.listCurrentTenantConnections();
        List<StarRocksConnection> starRocksConnections = starRocksConnectionService.listCurrentTenantConnections();
        List<JobExportDocument.JobDefinition> definitions = new ArrayList<>();
        for (Job job : jobs) {
            definitions.add(toExportDefinition(job, clusters, resources, channels, servers, starRocksConnections));
        }
        return JobExportDocument.builder()
                .schemaVersion(SCHEMA_VERSION)
                .kind(DOCUMENT_KIND)
                .sourceWorkspaceName(tenant.getTenantName())
                .sourceWorkspaceSlug(tenant.getTenantSlug())
                .jobs(definitions)
                .build();
    }

    public JobImportValidationResponse validateImport(JobExportDocument document) {
        validateDocumentHeader(document);
        List<FlinkCluster> clusters = flinkClusterService.listCurrentTenantClusters();
        List<FlinkJarResource> resources = flinkJarResourceService.listCurrentTenantResources();
        List<NotificationChannel> channels = notificationChannelService.listCurrentTenantChannelEntities();
        List<ServerConnection> servers = serverConnectionService.listCurrentTenantConnections();
        List<StarRocksConnection> starRocksConnections = starRocksConnectionService.listCurrentTenantConnections();
        return validateImport(document, clusters, resources, channels, servers, starRocksConnections);
    }

    private JobImportValidationResponse validateImport(
            JobExportDocument document,
            List<FlinkCluster> clusters,
            List<FlinkJarResource> resources,
            List<NotificationChannel> channels,
            List<ServerConnection> servers,
            List<StarRocksConnection> starRocksConnections) {
        Set<String> reservedNames = new LinkedHashSet<>();
        Set<String> existingNames = jobService.listCurrentTenantJobNames();
        List<JobImportValidationResponse.Item> items = new ArrayList<>();

        for (int index = 0; index < document.getJobs().size(); index++) {
            JobExportDocument.JobDefinition definition = document.getJobs().get(index);
            List<String> errors = new ArrayList<>();
            List<String> warnings = new ArrayList<>();
            validateSupportedFields("作业 " + (index + 1), definition.getUnsupportedFields(), errors);
            if (definition.getRuntime() != null) {
                validateSupportedFields("作业 " + (index + 1) + " 的运行时", definition.getRuntime().getUnsupportedFields(), errors);
            }
            if (definition.getServer() != null) {
                validateSupportedFields("作业 " + (index + 1) + " 的服务器连接", definition.getServer().getUnsupportedFields(), errors);
            }
            if (definition.getMainJar() != null) {
                validateSupportedFields("作业 " + (index + 1) + " 的主 JAR", definition.getMainJar().getUnsupportedFields(), errors);
            }
            for (JobExportDocument.ResourceReference dependency : safeList(definition.getDependencies())) {
                if (dependency != null) {
                    validateSupportedFields("作业 " + (index + 1) + " 的依赖资源", dependency.getUnsupportedFields(), errors);
                }
            }
            if (definition.getAlertChannel() != null) {
                validateSupportedFields("作业 " + (index + 1) + " 的告警渠道", definition.getAlertChannel().getUnsupportedFields(), errors);
            }
            if (definition.getStarRocks() != null) {
                validateSupportedFields("作业 " + (index + 1) + " 的 StarRocks 连接", definition.getStarRocks().getUnsupportedFields(), errors);
            }
            boolean shellJob = "SHELL".equalsIgnoreCase(definition.getJobType());
            boolean databaseSqlJob = "DB_SQL".equalsIgnoreCase(definition.getJobType());
            boolean udfJob = "FLINK_UDF".equalsIgnoreCase(definition.getJobType());
            FlinkCluster cluster = shellJob || databaseSqlJob ? null : resolveCluster(definition.getRuntime(), clusters);
            ServerConnection server = shellJob ? resolveServer(definition.getServer(), servers) : null;
            boolean usesDataSource = definition.getDataSource() != null;
            DataSourceConnection dataSource = null;
            if (usesDataSource) {
                validateSupportedFields("作业 " + (index + 1) + " 的数据源", definition.getDataSource().getUnsupportedFields(), errors);
                if (!databaseSqlJob || definition.getStarRocks() != null) {
                    errors.add("只有 DB SQL 作业可以绑定数据源，且只能绑定一个连接");
                } else {
                    dataSource = resolveDataSource(definition.getDataSource());
                    if (dataSource == null) errors.add("未找到匹配的数据源: " + definition.getDataSource().getName());
                }
            }
            StarRocksConnection starRocks = databaseSqlJob && !usesDataSource
                    ? resolveStarRocks(definition.getStarRocks(), starRocksConnections) : null;
            if (shellJob && server == null) {
                errors.add("未找到匹配的服务器连接: " + serverName(definition));
            } else if (databaseSqlJob && !usesDataSource && starRocks == null) {
                errors.add("未找到匹配的 StarRocks 连接: " + starRocksName(definition));
            } else if (!shellJob && !databaseSqlJob && cluster == null) {
                errors.add("未找到匹配的 Flink 运行时: " + runtimeName(definition));
            }
            if (udfJob) {
                if (!StringUtils.hasText(definition.getUdfFunctionName())
                        || !definition.getUdfFunctionName().matches("[A-Za-z_][A-Za-z0-9_]*")) {
                    errors.add("Flink UDF 必须提供有效的 SQL 函数名");
                }
                if (!StringUtils.hasText(definition.getMainClass())
                        || !definition.getMainClass().matches("[A-Za-z_$][A-Za-z0-9_$]*(\\.[A-Za-z_$][A-Za-z0-9_$]*)+")) {
                    errors.add("Flink UDF 必须提供完整 Java 类名");
                }
            }
            for (JobExportDocument.ResourceReference dependency : safeList(definition.getDependencies())) {
                if (dependency == null) {
                    errors.add("依赖资源不能为空");
                    continue;
                }
                if (resolveResource(dependency, resources) == null) {
                    errors.add("未找到依赖资源: " + resourceLabel(dependency));
                }
            }
            if (definition.getMainJar() != null && resolveResource(definition.getMainJar(), resources) == null) {
                errors.add("未找到主 JAR 资源: " + resourceLabel(definition.getMainJar()));
            } else if ("JAR".equalsIgnoreCase(definition.getJobType())
                    && definition.getMainJar() == null
                    && StringUtils.hasText(definition.getJarUri())) {
                warnings.add("主 JAR 使用原始 URI，导入后不会自动切换到当前环境资源: " + definition.getJarUri());
            }
            if (definition.getAlertChannel() != null
                    && resolveAlertChannel(definition.getAlertChannel(), channels) == null) {
                warnings.add("未找到告警渠道，将不绑定: " + definition.getAlertChannel().getName());
            }
            if (!StringUtils.hasText(definition.getJobName())) {
                errors.add("作业名称不能为空");
            }

            String resolvedName = nextAvailableName(definition.getJobName(), reservedNames, existingNames);
            reservedNames.add(resolvedName);
            if (!Objects.equals(resolvedName, definition.getJobName())) {
                warnings.add("名称已存在，导入后将重命名为 " + resolvedName);
            }

            if (cluster != null || server != null || starRocks != null || dataSource != null) {
                try {
                    Job candidate = fromImportDefinition(definition, cluster, server, starRocks, dataSource, resources, channels);
                    candidate.setTenantId(tenantAccessService.requireCurrentTenantId());
                    jobService.validateAndNormalizeDefinition(candidate, cluster);
                } catch (BusinessException exception) {
                    errors.add(exception.getMessage());
                }
            }
            items.add(JobImportValidationResponse.Item.builder()
                    .index(index)
                    .jobName(definition.getJobName())
                    .resolvedJobName(resolvedName)
                    .clusterId(cluster == null ? null : cluster.getId())
                    .clusterName(shellJob
                            ? server == null ? serverName(definition) : server.getConnectionName()
                            : usesDataSource ? definition.getDataSource().getName()
                            : databaseSqlJob ? starRocks == null ? starRocksName(definition) : starRocks.getConnectionName()
                            : cluster == null ? runtimeName(definition) : cluster.getClusterName())
                    .errors(errors)
                    .warnings(warnings)
                    .build());
        }
        return JobImportValidationResponse.builder()
                .valid(items.stream().allMatch(item -> item.getErrors().isEmpty()))
                .items(items)
                .build();
    }

    @Transactional
    public JobImportResponse importJobs(JobExportDocument document) {
        return importJobs(document, java.util.Map.of());
    }

    @Transactional
    public JobImportResponse importJobs(JobExportDocument document, java.util.Map<String, Long> targetIds) {
        validateDocumentHeader(document);
        List<FlinkCluster> clusters = flinkClusterService.listCurrentTenantClusters();
        List<FlinkJarResource> resources = flinkJarResourceService.listCurrentTenantResources();
        List<NotificationChannel> channels = notificationChannelService.listCurrentTenantChannelEntities();
        List<ServerConnection> servers = serverConnectionService.listCurrentTenantConnections();
        List<StarRocksConnection> starRocksConnections = starRocksConnectionService.listCurrentTenantConnections();
        JobImportValidationResponse validation = validateImport(document, clusters, resources, channels, servers, starRocksConnections);
        if (!validation.isValid()) {
            String firstError = validation.getItems().stream()
                    .flatMap(item -> item.getErrors().stream())
                    .findFirst()
                    .orElse("导入校验失败");
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), firstError);
        }
        List<JobResponse> imported = new ArrayList<>();
        for (JobImportValidationResponse.Item item : validation.getItems()) {
            JobExportDocument.JobDefinition definition = document.getJobs().get(item.getIndex());
            FlinkCluster cluster = resolveCluster(definition.getRuntime(), clusters);
            ServerConnection server = resolveServer(definition.getServer(), servers);
            StarRocksConnection starRocks = resolveStarRocks(definition.getStarRocks(), starRocksConnections);
            DataSourceConnection dataSource = resolveDataSource(definition.getDataSource());
            if (definition.getDataSource() != null && dataSource == null) {
                throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "导入数据源已不可用");
            }
            Job job = fromImportDefinition(definition, cluster, server, starRocks, dataSource, resources, channels);
            Long targetId = targetIds.get(definition.getJobName());
            if (targetId == null) {
                job.setJobName(item.getResolvedJobName());
                imported.add(JobResponse.from(jobService.createJob(job)));
            } else {
                job.setJobName(definition.getJobName());
                jobService.overwriteJobDefinition(targetId, job);
                imported.add(JobResponse.from(job));
            }
        }
        return JobImportResponse.builder()
                .importedCount(imported.size())
                .jobs(imported)
                .build();
    }

    private JobExportDocument.JobDefinition toExportDefinition(
            Job job,
            List<FlinkCluster> clusters,
            List<FlinkJarResource> resources,
            List<NotificationChannel> channels,
            List<ServerConnection> servers,
            List<StarRocksConnection> starRocksConnections) {
        boolean shellJob = "SHELL".equalsIgnoreCase(job.getJobType());
        boolean databaseSqlJob = "DB_SQL".equalsIgnoreCase(job.getJobType());
        boolean udfJob = "FLINK_UDF".equalsIgnoreCase(job.getJobType());
        FlinkCluster cluster = shellJob || databaseSqlJob ? null
                : findById(clusters, job.getClusterId(), FlinkCluster::getId, "Flink 运行时不存在");
        ServerConnection server = shellJob
                ? findById(servers, job.getServerConnectionId(), ServerConnection::getId, "服务器连接不存在")
                : null;
        DataSourceConnection dataSource = job.getDataSourceConnectionId() == null ? null
                : dataSourceConnectionService.requireDatabaseSqlSourceForExport(job.getDataSourceConnectionId(), job.getTenantId());
        StarRocksConnection starRocks = databaseSqlJob && dataSource == null
                ? findById(starRocksConnections, job.getStarrocksConnectionId(), StarRocksConnection::getId, "StarRocks 连接不存在")
                : null;
        List<JobExportDocument.ResourceReference> dependencies = (udfJob ? Set.<Long>of() : parseDependencyIds(job.getDependencyRefs())).stream()
                .map(id -> findById(resources, id, FlinkJarResource::getId, "依赖资源不存在"))
                .map(JobTransferService::toResourceReference)
                .toList();
        boolean jarJob = "JAR".equalsIgnoreCase(job.getJobType());
        boolean sqlJob = "SQL".equalsIgnoreCase(job.getJobType());
        JobExportDocument.ResourceReference mainJar = null;
        if (jarJob && StringUtils.hasText(job.getJarUri())) {
            mainJar = resources.stream()
                    .filter(resource -> ResourceStatus.ACTIVE.value().equals(resource.getStatus()))
                    .filter(resource -> FlinkJarLoadTarget.from(resource.getLoadTarget()) == FlinkJarLoadTarget.USER_LIB)
                    .filter(resource -> job.getJarUri().trim().equals(resource.getStorageUri()))
                    .findFirst()
                    .map(JobTransferService::toResourceReference)
                    .orElse(null);
        }
        JobExportDocument.AlertReference alert = null;
        if (job.getAlertChannelId() != null) {
            NotificationChannel channel = findById(
                    channels,
                    job.getAlertChannelId(),
                    NotificationChannel::getId,
                    "告警渠道不存在");
            alert = JobExportDocument.AlertReference.builder()
                    .name(channel.getName())
                    .type(channel.getType())
                    .build();
        }
        return JobExportDocument.JobDefinition.builder()
                .jobName(job.getJobName())
                .jobGroup(job.getJobGroup())
                .jobType(job.getJobType())
                .runtimeMode(job.getRuntimeMode())
                .submitType(job.getSubmitType())
                .executionMode(job.getExecutionMode())
                .databaseSqlStatementType(job.getDatabaseSqlStatementType())
                .databaseSqlResultAssertions(job.getDatabaseSqlResultAssertions())
                .databaseSqlAssertionLogic(job.getDatabaseSqlAssertionLogic())
                .content(job.getContent())
                .generateLineage(job.getGenerateLineage())
                .shellWorkingDirectory(shellJob ? job.getShellWorkingDirectory() : null)
                .mainClass(sqlJob ? null : job.getMainClass())
                .udfFunctionName(udfJob ? job.getUdfFunctionName() : null)
                .args(sqlJob ? JobVersionService.portableSqlArgs(job.getArgs()) : job.getArgs())
                .flinkConfig(job.getFlinkConfig())
                .parallelism(job.getParallelism())
                .jobManagerMemory(job.getJobManagerMemory())
                .jobManagerCpu(job.getJobManagerCpu())
                .taskManagerMemory(job.getTaskManagerMemory())
                .taskManagerCpu(job.getTaskManagerCpu())
                .taskSlots(job.getTaskSlots())
                .jarUri(jarJob && mainJar == null ? job.getJarUri() : null)
                .mainJar(mainJar)
                .description(job.getDescription())
                .jobTags(job.getJobTags())
                .docUrl(job.getDocUrl())
                .alertRule(job.getAlertRule()).alertRecipients(job.getAlertRecipients())
                .runtime(shellJob || databaseSqlJob ? null : JobExportDocument.RuntimeReference.builder()
                        .name(cluster.getClusterName())
                        .clusterType(cluster.getClusterType())
                        .deploymentMode(cluster.getDeploymentMode())
                        .build())
                .server(shellJob ? JobExportDocument.ServerReference.builder()
                        .name(server.getConnectionName())
                        .build() : null)
                .starRocks(starRocks == null ? null : JobExportDocument.StarRocksReference.builder().name(starRocks.getConnectionName()).build())
                .dataSource(dataSource == null ? null : JobExportDocument.DataSourceReference.builder()
                        .name(dataSource.getConnectionName()).engine(dataSource.getEngine()).build())
                .dependencies(dependencies)
                .alertChannel(alert)
                .build();
    }

    private DataSourceConnection resolveDataSource(JobExportDocument.DataSourceReference reference) {
        return reference == null ? null : dataSourceConnectionService.findDatabaseSqlSourceByName(reference.getName(), reference.getEngine());
    }

    private Job fromImportDefinition(
            JobExportDocument.JobDefinition definition,
            FlinkCluster cluster,
            ServerConnection server,
            StarRocksConnection starRocks,
            DataSourceConnection dataSource,
            List<FlinkJarResource> resources,
            List<NotificationChannel> channels) {
        Job job = new Job();
        job.setJobName(definition.getJobName());
        job.setJobGroup(definition.getJobGroup());
        job.setJobType(definition.getJobType());
        job.setRuntimeMode(definition.getRuntimeMode());
        job.setSubmitType(definition.getSubmitType());
        job.setExecutionMode(definition.getExecutionMode());
        job.setClusterId(cluster == null ? null : cluster.getId());
        job.setServerConnectionId(server == null ? null : server.getId());
        job.setStarrocksConnectionId(starRocks == null ? null : starRocks.getId());
        job.setDataSourceConnectionId(dataSource == null ? null : dataSource.getId());
        job.setDatabaseSqlStatementType(definition.getDatabaseSqlStatementType());
        job.setDatabaseSqlResultAssertions(definition.getDatabaseSqlResultAssertions());
        job.setDatabaseSqlAssertionLogic(definition.getDatabaseSqlAssertionLogic());
        job.setContent(definition.getContent());
        job.setGenerateLineage(definition.getGenerateLineage());
        job.setShellWorkingDirectory(definition.getShellWorkingDirectory());
        boolean sqlJob = "SQL".equalsIgnoreCase(definition.getJobType());
        job.setMainClass(sqlJob ? null : definition.getMainClass());
        job.setUdfFunctionName(definition.getUdfFunctionName());
        job.setArgs(sqlJob ? JobVersionService.portableSqlArgs(definition.getArgs()) : definition.getArgs());
        job.setFlinkConfig(definition.getFlinkConfig());
        job.setParallelism(definition.getParallelism());
        job.setJobManagerMemory(definition.getJobManagerMemory());
        job.setJobManagerCpu(definition.getJobManagerCpu());
        job.setTaskManagerMemory(definition.getTaskManagerMemory());
        job.setTaskManagerCpu(definition.getTaskManagerCpu());
        job.setTaskSlots(definition.getTaskSlots());
        FlinkJarResource mainJar = resolveResource(definition.getMainJar(), resources);
        job.setJarUri(sqlJob
                ? null
                : mainJar == null ? definition.getJarUri() : mainJar.getStorageUri());
        job.setDescription(definition.getDescription());
        job.setJobTags(definition.getJobTags());
        job.setDocUrl(definition.getDocUrl());
        job.setAlertRule(definition.getAlertRule());
        job.setAlertRecipients(definition.getAlertRecipients());
        job.setDependencyRefs(safeList(definition.getDependencies()).stream()
                .map(reference -> resolveResource(reference, resources))
                .filter(Objects::nonNull)
                .map(resource -> String.valueOf(resource.getId()))
                .distinct()
                .reduce((left, right) -> left + "," + right)
                .orElse(""));
        NotificationChannel channel = resolveAlertChannel(definition.getAlertChannel(), channels);
        job.setAlertChannelId(channel == null ? null : channel.getId());
        return job;
    }

    private static Job copyDefinition(Job source) {
        Job copy = new Job();
        copy.setJobName(source.getJobName());
        copy.setJobGroup(source.getJobGroup());
        copy.setJobType(source.getJobType());
        copy.setRuntimeMode(source.getRuntimeMode());
        copy.setSubmitType(source.getSubmitType());
        copy.setExecutionMode(source.getExecutionMode());
        copy.setClusterId(source.getClusterId());
        copy.setServerConnectionId(source.getServerConnectionId());
        copy.setStarrocksConnectionId(source.getStarrocksConnectionId());
        copy.setDataSourceConnectionId(source.getDataSourceConnectionId());
        copy.setDatabaseSqlStatementType(source.getDatabaseSqlStatementType());
        copy.setDatabaseSqlResultAssertions(source.getDatabaseSqlResultAssertions());
        copy.setDatabaseSqlAssertionLogic(source.getDatabaseSqlAssertionLogic());
        copy.setAlertChannelId(source.getAlertChannelId());
        copy.setAlertRule(source.getAlertRule());
        copy.setAlertRecipients(source.getAlertRecipients());
        copy.setJobTags(source.getJobTags());
        copy.setContent(source.getContent());
        copy.setGenerateLineage(source.getGenerateLineage());
        copy.setShellWorkingDirectory(source.getShellWorkingDirectory());
        copy.setMainClass(source.getMainClass());
        copy.setUdfFunctionName(source.getUdfFunctionName());
        copy.setArgs(source.getArgs());
        copy.setFlinkConfig(source.getFlinkConfig());
        copy.setParallelism(source.getParallelism());
        copy.setJobManagerMemory(source.getJobManagerMemory());
        copy.setJobManagerCpu(source.getJobManagerCpu());
        copy.setTaskManagerMemory(source.getTaskManagerMemory());
        copy.setTaskManagerCpu(source.getTaskManagerCpu());
        copy.setTaskSlots(source.getTaskSlots());
        copy.setJarUri(source.getJarUri());
        copy.setDependencyRefs(source.getDependencyRefs());
        copy.setDescription(source.getDescription());
        copy.setDocUrl(source.getDocUrl());
        return copy;
    }

    private FlinkCluster resolveCluster(JobExportDocument.RuntimeReference reference, List<FlinkCluster> clusters) {
        if (reference == null || !StringUtils.hasText(reference.getName())) {
            return null;
        }
        return clusters.stream()
                .filter(cluster -> reference.getName().trim().equals(cluster.getClusterName()))
                .filter(cluster -> !StringUtils.hasText(reference.getClusterType())
                        || reference.getClusterType().equalsIgnoreCase(cluster.getClusterType()))
                .filter(cluster -> !StringUtils.hasText(reference.getDeploymentMode())
                        || reference.getDeploymentMode().equalsIgnoreCase(cluster.getDeploymentMode()))
                .findFirst()
                .orElse(null);
    }

    private static ServerConnection resolveServer(
            JobExportDocument.ServerReference reference,
            List<ServerConnection> servers) {
        if (reference == null || !StringUtils.hasText(reference.getName())) {
            return null;
        }
        return servers.stream()
                .filter(server -> reference.getName().trim().equals(server.getConnectionName()))
                .findFirst()
                .orElse(null);
    }

    private static StarRocksConnection resolveStarRocks(
            JobExportDocument.StarRocksReference reference,
            List<StarRocksConnection> connections) {
        if (reference == null || !StringUtils.hasText(reference.getName())) return null;
        return connections.stream()
                .filter(connection -> reference.getName().trim().equals(connection.getConnectionName()))
                .findFirst()
                .orElse(null);
    }

    private FlinkJarResource resolveResource(
            JobExportDocument.ResourceReference reference,
            List<FlinkJarResource> resources) {
        if (reference == null || !StringUtils.hasText(reference.getName())) {
            return null;
        }
        return resources.stream()
                .filter(resource -> ResourceStatus.ACTIVE.value().equals(resource.getStatus()))
                .filter(resource -> reference.getName().trim().equals(resource.getResourceName()))
                .filter(resource -> !StringUtils.hasText(reference.getVersion())
                        || reference.getVersion().equals(resource.getResourceVersion()))
                .filter(resource -> !StringUtils.hasText(reference.getChecksum())
                        || reference.getChecksum().equalsIgnoreCase(resource.getChecksum()))
                .filter(resource -> !StringUtils.hasText(reference.getLoadTarget())
                        || reference.getLoadTarget().equalsIgnoreCase(FlinkJarLoadTarget.from(resource.getLoadTarget()).name()))
                .findFirst()
                .orElse(null);
    }

    private static NotificationChannel resolveAlertChannel(
            JobExportDocument.AlertReference reference,
            List<NotificationChannel> channels) {
        if (reference == null || !StringUtils.hasText(reference.getName())) {
            return null;
        }
        return channels.stream()
                .filter(channel -> reference.getName().trim().equals(channel.getName()))
                .filter(channel -> !StringUtils.hasText(reference.getType())
                        || reference.getType().equalsIgnoreCase(channel.getType()))
                .findFirst()
                .orElse(null);
    }

    private String nextAvailableName(String preferredName) {
        return nextAvailableName(preferredName, Set.of());
    }

    private String nextAvailableName(String preferredName, Set<String> reservedNames) {
        return nextAvailableName(preferredName, reservedNames, null);
    }

    private String nextAvailableName(
            String preferredName,
            Set<String> reservedNames,
            Set<String> existingNames) {
        String base = StringUtils.hasText(preferredName) ? preferredName.trim() : "imported-job";
        String candidate = trimName(base);
        int suffix = 2;
        while (reservedNames.contains(candidate)
                || (existingNames == null ? jobNameExists(candidate) : existingNames.contains(candidate))) {
            String suffixText = "-" + suffix++;
            candidate = trimName(base, 256 - suffixText.length()) + suffixText;
        }
        return candidate;
    }

    private boolean jobNameExists(String name) {
        return jobService.lambdaQuery()
                .eq(Job::getTenantId, tenantAccessService.requireCurrentTenantId())
                .eq(Job::getJobName, name)
                .count() > 0;
    }

    private static String trimName(String name) {
        return trimName(name, 256);
    }

    private static String trimName(String name, int maxLength) {
        return name.length() <= maxLength ? name : name.substring(0, maxLength);
    }

    static void validateDocumentHeader(JobExportDocument document) {
        if (document == null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "导入文档不能为空");
        }
        Integer schemaVersion = document.getSchemaVersion();
        if (!Objects.equals(schemaVersion, 2) && !Objects.equals(schemaVersion, SCHEMA_VERSION)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "不支持的 schemaVersion: " + document.getSchemaVersion());
        }
        if (Objects.equals(schemaVersion, 2) && document.getJobs() != null) {
            document.getJobs().stream()
                    .filter(Objects::nonNull)
                    .filter(job -> "CHECK".equalsIgnoreCase(job.getDatabaseSqlStatementType()))
                    .forEach(job -> job.setDatabaseSqlStatementType("QUERY"));
        }
        if (!DOCUMENT_KIND.equals(document.getKind())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "不支持的导入文档类型: " + document.getKind());
        }
        if (document.getJobs() == null || document.getJobs().isEmpty()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "导入文档中没有作业");
        }
        if (document.getJobs().size() > 100) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "单次最多导入 100 个作业");
        }
        if (document.getJobs().stream().anyMatch(Objects::isNull)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "作业定义不能为空");
        }
        if (!document.getUnsupportedFields().isEmpty()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "导入文档包含不支持的字段: " + String.join(", ", document.getUnsupportedFields()));
        }
    }

    private static JobExportDocument.ResourceReference toResourceReference(FlinkJarResource resource) {
        return JobExportDocument.ResourceReference.builder()
                .name(resource.getResourceName())
                .version(resource.getResourceVersion())
                .checksum(resource.getChecksum())
                .loadTarget(FlinkJarLoadTarget.from(resource.getLoadTarget()).name())
                .build();
    }

    private static void validateSupportedFields(String subject, Set<String> unsupportedFields, List<String> errors) {
        if (!unsupportedFields.isEmpty()) {
            errors.add(subject + " 包含不支持的字段: " + String.join(", ", unsupportedFields));
        }
    }

    private static <T> T findById(
            List<T> values,
            Long id,
            Function<T, Long> idExtractor,
            String message) {
        return values.stream()
                .filter(value -> Objects.equals(idExtractor.apply(value), id))
                .findFirst()
                .orElseThrow(() -> new BusinessException(ResultCode.NOT_FOUND.getCode(), message));
    }

    private static Set<Long> parseDependencyIds(String dependencyRefs) {
        Set<Long> ids = new LinkedHashSet<>();
        if (!StringUtils.hasText(dependencyRefs)) {
            return ids;
        }
        for (String part : dependencyRefs.split(",")) {
            try {
                ids.add(Long.parseLong(part.trim()));
            } catch (NumberFormatException exception) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "作业依赖资源引用不合法");
            }
        }
        return ids;
    }

    private static <T> List<T> safeList(List<T> values) {
        return values == null ? List.of() : values;
    }

    private static String runtimeName(JobExportDocument.JobDefinition definition) {
        return definition.getRuntime() == null ? "-" : definition.getRuntime().getName();
    }

    private static String serverName(JobExportDocument.JobDefinition definition) {
        return definition.getServer() == null ? "-" : definition.getServer().getName();
    }

    private static String starRocksName(JobExportDocument.JobDefinition definition) {
        return definition.getStarRocks() == null ? "-" : definition.getStarRocks().getName();
    }

    private static String resourceLabel(JobExportDocument.ResourceReference reference) {
        return reference.getName() + (StringUtils.hasText(reference.getVersion()) ? ":" + reference.getVersion() : "");
    }
}
