package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJarResource;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.NotificationChannel;
import com.rayflow.server.model.enums.ResourceStatus;
import com.rayflow.server.model.request.flink.FlinkJobCopyRequest;
import com.rayflow.server.model.response.flink.FlinkJobExportDocument;
import com.rayflow.server.model.response.flink.FlinkJobImportResponse;
import com.rayflow.server.model.response.flink.FlinkJobImportValidationResponse;
import com.rayflow.server.model.response.flink.FlinkJobResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;

@Service
@RequiredArgsConstructor
public class FlinkJobTransferService {

    public static final int SCHEMA_VERSION = 1;
    public static final String DOCUMENT_KIND = "RayFlowFlinkJobs";

    private final FlinkJobService flinkJobService;
    private final FlinkClusterService flinkClusterService;
    private final FlinkJarResourceService flinkJarResourceService;
    private final NotificationChannelService notificationChannelService;
    private final TenantAccessService tenantAccessService;

    @Transactional
    public FlinkJob copy(Long id, FlinkJobCopyRequest request) {
        FlinkJob source = flinkJobService.getRequired(id);
        FlinkJob copy = copyDefinition(source);
        String requestedName = request == null ? null : request.getJobName();
        copy.setJobName(nextAvailableName(StringUtils.hasText(requestedName)
                ? requestedName.trim()
                : source.getJobName() + "-copy"));
        if (request != null && request.getJobGroup() != null) {
            copy.setJobGroup(request.getJobGroup());
        }
        if (request != null && request.getClusterId() != null) {
            copy.setClusterId(request.getClusterId());
        }
        return flinkJobService.createJob(copy);
    }

    public FlinkJobExportDocument exportJobs(List<Long> ids) {
        if (ids == null || ids.isEmpty()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "请选择要导出的作业");
        }
        List<FlinkJobExportDocument.JobDefinition> definitions = new ArrayList<>();
        for (Long id : new LinkedHashSet<>(ids)) {
            definitions.add(toExportDefinition(flinkJobService.getRequired(id)));
        }
        return FlinkJobExportDocument.builder()
                .schemaVersion(SCHEMA_VERSION)
                .kind(DOCUMENT_KIND)
                .exportedAt(OffsetDateTime.now())
                .jobs(definitions)
                .build();
    }

    public FlinkJobImportValidationResponse validateImport(FlinkJobExportDocument document) {
        validateDocumentHeader(document);
        List<FlinkCluster> clusters = flinkClusterService.listCurrentTenantClusters();
        List<FlinkJarResource> resources = flinkJarResourceService.listCurrentTenantResources();
        List<NotificationChannel> channels = notificationChannelService.lambdaQuery()
                .eq(NotificationChannel::getTenantId, tenantAccessService.requireCurrentTenantId())
                .list();
        Set<String> reservedNames = new LinkedHashSet<>();
        List<FlinkJobImportValidationResponse.Item> items = new ArrayList<>();

        for (int index = 0; index < document.getJobs().size(); index++) {
            FlinkJobExportDocument.JobDefinition definition = document.getJobs().get(index);
            List<String> errors = new ArrayList<>();
            List<String> warnings = new ArrayList<>();
            FlinkCluster cluster = resolveCluster(definition.getRuntime(), clusters);
            if (cluster == null) {
                errors.add("未找到匹配的 Flink 运行时: " + runtimeName(definition));
            }
            for (FlinkJobExportDocument.ResourceReference dependency : safeList(definition.getDependencies())) {
                if (resolveResource(dependency, resources) == null) {
                    errors.add("未找到依赖资源: " + resourceLabel(dependency));
                }
            }
            if (definition.getAlertChannel() != null
                    && resolveAlertChannel(definition.getAlertChannel(), channels) == null) {
                warnings.add("未找到告警渠道，将不绑定: " + definition.getAlertChannel().getName());
            }
            if (!StringUtils.hasText(definition.getJobName())) {
                errors.add("作业名称不能为空");
            }

            String resolvedName = nextAvailableName(definition.getJobName(), reservedNames);
            reservedNames.add(resolvedName);
            if (!Objects.equals(resolvedName, definition.getJobName())) {
                warnings.add("名称已存在，导入后将重命名为 " + resolvedName);
            }

            if (cluster != null) {
                try {
                    FlinkJob candidate = fromImportDefinition(definition, cluster, resources, channels);
                    FlinkJobDefinitionPolicy.normalize(candidate);
                    FlinkJobDefinitionPolicy.validateRuntimeCompatibility(candidate, cluster);
                } catch (BusinessException exception) {
                    errors.add(exception.getMessage());
                }
            }
            items.add(FlinkJobImportValidationResponse.Item.builder()
                    .index(index)
                    .jobName(definition.getJobName())
                    .resolvedJobName(resolvedName)
                    .clusterId(cluster == null ? null : cluster.getId())
                    .clusterName(cluster == null ? runtimeName(definition) : cluster.getClusterName())
                    .errors(errors)
                    .warnings(warnings)
                    .build());
        }
        return FlinkJobImportValidationResponse.builder()
                .valid(items.stream().allMatch(item -> item.getErrors().isEmpty()))
                .items(items)
                .build();
    }

    @Transactional
    public FlinkJobImportResponse importJobs(FlinkJobExportDocument document) {
        FlinkJobImportValidationResponse validation = validateImport(document);
        if (!validation.isValid()) {
            String firstError = validation.getItems().stream()
                    .flatMap(item -> item.getErrors().stream())
                    .findFirst()
                    .orElse("导入校验失败");
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), firstError);
        }
        List<FlinkCluster> clusters = flinkClusterService.listCurrentTenantClusters();
        List<FlinkJarResource> resources = flinkJarResourceService.listCurrentTenantResources();
        List<NotificationChannel> channels = notificationChannelService.lambdaQuery()
                .eq(NotificationChannel::getTenantId, tenantAccessService.requireCurrentTenantId())
                .list();
        List<FlinkJobResponse> imported = new ArrayList<>();
        for (FlinkJobImportValidationResponse.Item item : validation.getItems()) {
            FlinkJobExportDocument.JobDefinition definition = document.getJobs().get(item.getIndex());
            FlinkCluster cluster = resolveCluster(definition.getRuntime(), clusters);
            FlinkJob job = fromImportDefinition(definition, Objects.requireNonNull(cluster), resources, channels);
            job.setJobName(item.getResolvedJobName());
            imported.add(FlinkJobResponse.from(flinkJobService.createJob(job)));
        }
        return FlinkJobImportResponse.builder()
                .importedCount(imported.size())
                .jobs(imported)
                .build();
    }

    private FlinkJobExportDocument.JobDefinition toExportDefinition(FlinkJob job) {
        FlinkCluster cluster = flinkClusterService.getRequired(job.getClusterId());
        List<FlinkJobExportDocument.ResourceReference> dependencies = parseDependencyIds(job.getDependencyRefs()).stream()
                .map(flinkJarResourceService::getRequired)
                .map(resource -> FlinkJobExportDocument.ResourceReference.builder()
                        .name(resource.getResourceName())
                        .version(resource.getResourceVersion())
                        .checksum(resource.getChecksum())
                        .build())
                .toList();
        FlinkJobExportDocument.AlertReference alert = null;
        if (job.getAlertChannelId() != null) {
            NotificationChannel channel = notificationChannelService.getRequired(job.getAlertChannelId());
            alert = FlinkJobExportDocument.AlertReference.builder()
                    .name(channel.getName())
                    .type(channel.getType())
                    .build();
        }
        return FlinkJobExportDocument.JobDefinition.builder()
                .jobName(job.getJobName())
                .jobGroup(job.getJobGroup())
                .jobType(job.getJobType())
                .runtimeMode(job.getRuntimeMode())
                .submitType(job.getSubmitType())
                .executionMode(job.getExecutionMode())
                .content(job.getContent())
                .mainClass(job.getMainClass())
                .args(job.getArgs())
                .flinkConfig(job.getFlinkConfig())
                .parallelism(job.getParallelism())
                .jobManagerMemory(job.getJobManagerMemory())
                .jobManagerCpu(job.getJobManagerCpu())
                .taskManagerMemory(job.getTaskManagerMemory())
                .taskManagerCpu(job.getTaskManagerCpu())
                .taskSlots(job.getTaskSlots())
                .jarUri(job.getJarUri())
                .description(job.getDescription())
                .jobTags(job.getJobTags())
                .docUrl(job.getDocUrl())
                .alertRule(job.getAlertRule())
                .runtime(FlinkJobExportDocument.RuntimeReference.builder()
                        .name(cluster.getClusterName())
                        .clusterType(cluster.getClusterType())
                        .deploymentMode(cluster.getDeploymentMode())
                        .build())
                .dependencies(dependencies)
                .alertChannel(alert)
                .build();
    }

    private FlinkJob fromImportDefinition(
            FlinkJobExportDocument.JobDefinition definition,
            FlinkCluster cluster,
            List<FlinkJarResource> resources,
            List<NotificationChannel> channels) {
        FlinkJob job = new FlinkJob();
        job.setJobName(definition.getJobName());
        job.setJobGroup(definition.getJobGroup());
        job.setJobType(definition.getJobType());
        job.setRuntimeMode(definition.getRuntimeMode());
        job.setSubmitType(definition.getSubmitType());
        job.setExecutionMode(definition.getExecutionMode());
        job.setClusterId(cluster.getId());
        job.setContent(definition.getContent());
        job.setMainClass(definition.getMainClass());
        job.setArgs(definition.getArgs());
        job.setFlinkConfig(definition.getFlinkConfig());
        job.setParallelism(definition.getParallelism());
        job.setJobManagerMemory(definition.getJobManagerMemory());
        job.setJobManagerCpu(definition.getJobManagerCpu());
        job.setTaskManagerMemory(definition.getTaskManagerMemory());
        job.setTaskManagerCpu(definition.getTaskManagerCpu());
        job.setTaskSlots(definition.getTaskSlots());
        job.setJarUri(definition.getJarUri());
        job.setDescription(definition.getDescription());
        job.setJobTags(definition.getJobTags());
        job.setDocUrl(definition.getDocUrl());
        job.setAlertRule(definition.getAlertRule());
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

    private static FlinkJob copyDefinition(FlinkJob source) {
        FlinkJob copy = new FlinkJob();
        copy.setJobName(source.getJobName());
        copy.setJobGroup(source.getJobGroup());
        copy.setJobType(source.getJobType());
        copy.setRuntimeMode(source.getRuntimeMode());
        copy.setSubmitType(source.getSubmitType());
        copy.setExecutionMode(source.getExecutionMode());
        copy.setClusterId(source.getClusterId());
        copy.setAlertChannelId(source.getAlertChannelId());
        copy.setAlertRule(source.getAlertRule());
        copy.setJobTags(source.getJobTags());
        copy.setContent(source.getContent());
        copy.setMainClass(source.getMainClass());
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

    private FlinkCluster resolveCluster(FlinkJobExportDocument.RuntimeReference reference, List<FlinkCluster> clusters) {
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

    private FlinkJarResource resolveResource(
            FlinkJobExportDocument.ResourceReference reference,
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
                .findFirst()
                .orElse(null);
    }

    private static NotificationChannel resolveAlertChannel(
            FlinkJobExportDocument.AlertReference reference,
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
        String base = StringUtils.hasText(preferredName) ? preferredName.trim() : "imported-job";
        String candidate = trimName(base);
        int suffix = 2;
        while (reservedNames.contains(candidate) || jobNameExists(candidate)) {
            String suffixText = "-" + suffix++;
            candidate = trimName(base, 256 - suffixText.length()) + suffixText;
        }
        return candidate;
    }

    private boolean jobNameExists(String name) {
        return flinkJobService.lambdaQuery()
                .eq(FlinkJob::getTenantId, tenantAccessService.requireCurrentTenantId())
                .eq(FlinkJob::getJobName, name)
                .count() > 0;
    }

    private static String trimName(String name) {
        return trimName(name, 256);
    }

    private static String trimName(String name, int maxLength) {
        return name.length() <= maxLength ? name : name.substring(0, maxLength);
    }

    private static void validateDocumentHeader(FlinkJobExportDocument document) {
        if (document == null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "导入文档不能为空");
        }
        if (!Objects.equals(document.getSchemaVersion(), SCHEMA_VERSION)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "不支持的 schemaVersion: " + document.getSchemaVersion());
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

    private static String runtimeName(FlinkJobExportDocument.JobDefinition definition) {
        return definition.getRuntime() == null ? "-" : definition.getRuntime().getName();
    }

    private static String resourceLabel(FlinkJobExportDocument.ResourceReference reference) {
        return reference.getName() + (StringUtils.hasText(reference.getVersion()) ? ":" + reference.getVersion() : "");
    }
}
