package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.response.job.JobComparisonResponse;
import com.rayflow.server.model.response.job.JobExportDocument;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeMap;

@Service
@RequiredArgsConstructor
public class JobComparisonService {
    private static final int MAX_SOURCE_JOBS = 1000;
    private static final Set<String> COMPARABLE_JOB_TYPES = Set.of("SQL", "JAR", "SHELL", "STARROCKS_SQL");
    private static final String K8S_APPLICATION = "k8s-application";

    private final JobMapper jobMapper;
    private final TenantAccessService tenantAccessService;
    private final ObjectMapper objectMapper;
    private final WorkspacePermissionService workspacePermissionService;

    public JobComparisonResponse compareDocument(JobExportDocument document) {
        Set<String> readableTypes = Set.copyOf(workspacePermissionService.jobTypesWithPermission("read"));
        List<String> permittedTypes = workspacePermissionService.jobTypesWithPermission("transfer").stream()
                .filter(readableTypes::contains).filter(COMPARABLE_JOB_TYPES::contains).toList();
        return compareDocument(tenantAccessService.requireCurrentTenant(), comparisonSnapshot(document, permittedTypes), permittedTypes);
    }

    private JobComparisonResponse compareDocument(Tenant localWorkspace, JobExportDocument document, List<String> permittedTypes) {
        Long tenantId = localWorkspace.getId();
        boolean includesSettings = JobTransferService.DOCUMENT_KIND.equals(document.getKind())
                && Objects.equals(JobTransferService.SCHEMA_VERSION, document.getSchemaVersion());
        List<Job> localJobs = permittedTypes.isEmpty() ? List.of() : jobMapper.selectList(new LambdaQueryWrapper<Job>()
                .select(Job::getId, Job::getJobName, Job::getJobGroup, Job::getContent,
                        Job::getJobType, Job::getMainClass, Job::getArgs, Job::getJarUri,
                        Job::getParallelism, Job::getFlinkConfig, Job::getJobManagerMemory,
                        Job::getJobManagerCpu, Job::getTaskManagerMemory, Job::getTaskManagerCpu,
                        Job::getTaskSlots, Job::getRuntimeMode, Job::getExecutionMode,
                        Job::getShellWorkingDirectory, Job::getStarrocksStatementType,
                        Job::getStarrocksResultAssertions, Job::getStarrocksAssertionLogic)
                .eq(Job::getTenantId, tenantId)
                .in(Job::getJobType, permittedTypes)
                .orderByAsc(Job::getJobGroup, Job::getJobName));

        Map<String, JobExportDocument.JobDefinition> productionByKey = new LinkedHashMap<>();
        for (JobExportDocument.JobDefinition job : document.getJobs()) {
            if (job != null) {
                productionByKey.putIfAbsent(jobKey(job.getJobGroup(), job.getJobName()), job);
            }
        }

        List<JobComparisonResponse.ComparisonItem> items = new ArrayList<>();
        for (Job local : localJobs) {
            String key = jobKey(local.getJobGroup(), local.getJobName());
            JobExportDocument.JobDefinition production = productionByKey.remove(key);
            String localSql = value(local.getContent());
            String productionSql = production == null ? null : value(production.getContent());
            List<String> differences = production == null ? List.of() : differences(local, production, includesSettings);
            String status = production == null ? "TEST_ONLY" : differences.isEmpty() ? "IDENTICAL" : "CHANGED";
            items.add(item(key, status, local.getId(), local.getJobName(), local.getJobGroup(), differences,
                    localSql, productionSql, local.getParallelism(),
                    production == null ? null : production.getParallelism(),
                    comparableFlinkConfig(local.getFlinkConfig(), local.getExecutionMode()),
                    production == null ? null : comparableFlinkConfig(
                            production.getFlinkConfig(), production.getExecutionMode()),
                    flinkResources(local), production == null ? null : flinkResources(production),
                    local.getRuntimeMode(), production == null ? null : production.getRuntimeMode(),
                    local.getExecutionMode(), production == null ? null : production.getExecutionMode(),
                    local.getJobType(), production == null ? null : production.getJobType(),
                    jarConfig(local), production == null ? null : jarConfig(production),
                    jobConfig(local), production == null ? null : jobConfig(production)));
        }
        for (Map.Entry<String, JobExportDocument.JobDefinition> entry : productionByKey.entrySet()) {
            JobExportDocument.JobDefinition production = entry.getValue();
            items.add(item(entry.getKey(), "PROD_ONLY", null, production.getJobName(), production.getJobGroup(),
                    List.of(), null, value(production.getContent()), null, production.getParallelism(), null,
                    comparableFlinkConfig(production.getFlinkConfig(), production.getExecutionMode()), null,
                    flinkResources(production), null, production.getRuntimeMode(), null, production.getExecutionMode(), null,
                    production.getJobType(), null, jarConfig(production), null, jobConfig(production)));
        }

        Map<String, Long> counts = new LinkedHashMap<>();
        for (String status : List.of("CHANGED", "TEST_ONLY", "PROD_ONLY", "IDENTICAL")) {
            counts.put(status, items.stream().filter(item -> status.equals(item.getStatus())).count());
        }
        return JobComparisonResponse.builder()
                .localWorkspaceName(localWorkspace.getTenantName())
                .productionWorkspaceName(trimToNull(document.getSourceWorkspaceName()))
                .counts(counts)
                .items(items)
                .build();
    }

    private static JobComparisonResponse.ComparisonItem item(String key, String status, Long localJobId,
                                                                   String jobName, String jobGroup,
                                                                   List<String> differences,
                                                                   String localSql, String productionSql,
                                                                   Integer localParallelism, Integer productionParallelism,
                                                                   String localFlinkConfig, String productionFlinkConfig,
                                                                   String localFlinkResources, String productionFlinkResources,
                                                                   String localRuntimeMode, String productionRuntimeMode,
                                                                   String localExecutionMode, String productionExecutionMode,
                                                                   String localJobType, String productionJobType,
                                                                   String localJarConfig, String productionJarConfig,
                                                                   String localJobConfig, String productionJobConfig) {
        return JobComparisonResponse.ComparisonItem.builder()
                .key(key).status(status).localJobId(localJobId).jobName(jobName).jobGroup(jobGroup)
                .localJobType(localJobType).productionJobType(productionJobType)
                .differences(differences).localSql(localSql).productionSql(productionSql)
                .localJarConfig(localJarConfig).productionJarConfig(productionJarConfig)
                .localJobConfig(localJobConfig).productionJobConfig(productionJobConfig)
                .localParallelism(localParallelism).productionParallelism(productionParallelism)
                .localFlinkConfig(localFlinkConfig).productionFlinkConfig(productionFlinkConfig)
                .localFlinkResources(localFlinkResources).productionFlinkResources(productionFlinkResources)
                .localRuntimeMode(localRuntimeMode).productionRuntimeMode(productionRuntimeMode)
                .localExecutionMode(localExecutionMode).productionExecutionMode(productionExecutionMode).build();
    }

    private List<String> differences(Job local, JobExportDocument.JobDefinition production,
                                     boolean includesSettings) {
        List<String> differences = new ArrayList<>();
        boolean sameJobType = Objects.equals(normalizeJobType(local.getJobType()), normalizeJobType(production.getJobType()));
        if (!sameJobType) {
            differences.add("JOB_TYPE");
        } else if (Set.of("SQL", "STARROCKS_SQL").contains(normalizeJobType(local.getJobType()))
                && !Objects.equals(normalizeSql(local.getContent()), normalizeSql(production.getContent()))) {
            differences.add("SQL");
        } else if ("JAR".equals(normalizeJobType(local.getJobType())) && !sameJarConfig(local, production)) {
            differences.add("JAR");
        }
        if (sameJobType && "SHELL".equalsIgnoreCase(local.getJobType())
                && !value(local.getContent()).replace("\r\n", "\n").equals(value(production.getContent()).replace("\r\n", "\n"))) {
            differences.add("SHELL");
        }
        if (sameJobType && Set.of("SHELL", "STARROCKS_SQL").contains(normalizeJobType(local.getJobType()))
                && !jobConfig(local).equals(jobConfig(production))) {
            differences.add("JOB_CONFIG");
        }
        if (!Set.of("SQL", "JAR").contains(normalizeJobType(local.getJobType()))
                || !Set.of("SQL", "JAR").contains(normalizeJobType(production.getJobType()))) return differences;
        if (includesSettings && !Objects.equals(local.getParallelism(), production.getParallelism())) {
            differences.add("PARALLELISM");
        }
        if (includesSettings && StringUtils.hasText(production.getRuntimeMode())
                && !Objects.equals(normalizeRuntimeMode(local.getRuntimeMode()),
                normalizeRuntimeMode(production.getRuntimeMode()))) {
            differences.add("RUNTIME_MODE");
        }
        boolean productionModeKnown = StringUtils.hasText(production.getExecutionMode());
        boolean sameExecutionMode = Objects.equals(local.getExecutionMode(), production.getExecutionMode());
        if (includesSettings && productionModeKnown && !sameExecutionMode) {
            differences.add("EXECUTION_MODE");
        }
        if (includesSettings && !sameFlinkConfig(local.getFlinkConfig(), local.getExecutionMode(),
                production.getFlinkConfig(), production.getExecutionMode())) {
            differences.add("FLINK_CONFIG");
        }
        if (includesSettings && sameExecutionMode && isK8sApplication(local.getExecutionMode())
                && isK8sApplication(production.getExecutionMode())
                && !flinkResourceValues(local).equals(flinkResourceValues(production))) {
            differences.add("FLINK_RESOURCES");
        }
        return differences;
    }

    private String jobConfig(Job job) {
        return jobConfig(job.getJobType(), job.getShellWorkingDirectory(), job.getStarrocksStatementType(),
                job.getStarrocksResultAssertions(), job.getStarrocksAssertionLogic());
    }

    private String jobConfig(JobExportDocument.JobDefinition job) {
        return jobConfig(job.getJobType(), job.getShellWorkingDirectory(), job.getStarrocksStatementType(),
                job.getStarrocksResultAssertions(), job.getStarrocksAssertionLogic());
    }

    private String jobConfig(String type, String directory, String statementType, String assertions, String logic) {
        Map<String, Object> config = new LinkedHashMap<>();
        if ("SHELL".equalsIgnoreCase(type)) config.put("workingDirectory", trimToNull(directory));
        if ("STARROCKS_SQL".equalsIgnoreCase(type)) {
            config.put("statementType", StringUtils.hasText(statementType) ? statementType.toUpperCase(Locale.ROOT) : "QUERY");
            config.put("resultAssertions", StringUtils.hasText(assertions) ? parseJsonOrText(assertions) : List.of());
            config.put("assertionLogic", StringUtils.hasText(logic) ? logic.toUpperCase(Locale.ROOT) : "AND");
        }
        return writeComparableJson(config);
    }

    private String flinkResources(Job job) {
        return writeComparableJson(flinkResourceValues(job));
    }

    private String flinkResources(JobExportDocument.JobDefinition job) {
        return writeComparableJson(flinkResourceValues(job));
    }

    private String jarConfig(Job job) {
        return writeComparableJson(jarConfigValues(
                job.getContent(), job.getMainClass(), job.getArgs(), job.getJarUri()));
    }

    private String jarConfig(JobExportDocument.JobDefinition job) {
        return writeComparableJson(jarConfigValues(
                job.getContent(), job.getMainClass(), job.getArgs(), job.getJarUri()));
    }

    private boolean sameJarConfig(Job local, JobExportDocument.JobDefinition production) {
        return jarConfig(local).equals(jarConfig(production));
    }

    private Map<String, Object> jarConfigValues(String content, String mainClass, String args, String jarUri) {
        Map<String, Object> values = new LinkedHashMap<>();
        values.put("artifact", trimToNull(content));
        values.put("mainClass", trimToNull(mainClass));
        values.put("args", parseJsonOrText(args));
        values.put("jarUri", trimToNull(jarUri));
        return values;
    }

    private Object parseJsonOrText(String value) {
        if (!StringUtils.hasText(value)) return null;
        try {
            return canonicalJson(objectMapper.readTree(value));
        } catch (JsonProcessingException exception) {
            return value.trim();
        }
    }

    private static Map<String, Object> flinkResourceValues(Job job) {
        Map<String, Object> values = new LinkedHashMap<>();
        if (!isK8sApplication(job.getExecutionMode())) return values;
        values.put("jobManagerMemory", job.getJobManagerMemory());
        values.put("jobManagerCpu", job.getJobManagerCpu());
        values.put("taskManagerMemory", job.getTaskManagerMemory());
        values.put("taskManagerCpu", job.getTaskManagerCpu());
        values.put("taskSlots", job.getTaskSlots());
        return values;
    }

    private static Map<String, Object> flinkResourceValues(JobExportDocument.JobDefinition job) {
        Map<String, Object> values = new LinkedHashMap<>();
        if (!isK8sApplication(job.getExecutionMode())) return values;
        values.put("jobManagerMemory", job.getJobManagerMemory());
        values.put("jobManagerCpu", job.getJobManagerCpu());
        values.put("taskManagerMemory", job.getTaskManagerMemory());
        values.put("taskManagerCpu", job.getTaskManagerCpu());
        values.put("taskSlots", job.getTaskSlots());
        return values;
    }

    private String writeComparableJson(Map<String, Object> values) {
        try {
            return objectMapper.writerWithDefaultPrettyPrinter().writeValueAsString(values);
        } catch (JsonProcessingException exception) {
            throw new IllegalStateException(exception);
        }
    }

    private boolean sameFlinkConfig(String left, String leftExecutionMode,
                                    String right, String rightExecutionMode) {
        return Objects.equals(comparableFlinkConfig(left, leftExecutionMode),
                comparableFlinkConfig(right, rightExecutionMode));
    }

    private String comparableFlinkConfig(String value, String executionMode) {
        try {
            JsonNode parsed = canonicalJson(objectMapper.readTree(StringUtils.hasText(value) ? value : "{}"));
            if (parsed.isObject()) {
                ObjectNode object = (ObjectNode) parsed;
                Set<String> controlledKeys = JobDefinitionPolicy.controlledFlinkConfigKeys(executionMode);
                List<String> keysToRemove = new ArrayList<>();
                object.fieldNames().forEachRemaining(key -> {
                    if (controlledKeys.contains(key.toLowerCase(Locale.ROOT))) keysToRemove.add(key);
                });
                keysToRemove.forEach(object::remove);
            }
            return objectMapper.writerWithDefaultPrettyPrinter().writeValueAsString(parsed);
        } catch (JsonProcessingException exception) {
            return value.trim();
        }
    }

    private static boolean isK8sApplication(String executionMode) {
        return K8S_APPLICATION.equalsIgnoreCase(trimToEmpty(executionMode));
    }

    private JsonNode canonicalJson(JsonNode node) {
        if (node.isObject()) {
            ObjectNode result = objectMapper.createObjectNode();
            Map<String, JsonNode> fields = new TreeMap<>();
            node.fields().forEachRemaining(field -> fields.put(field.getKey(), field.getValue()));
            fields.forEach((key, child) -> result.set(key, canonicalJson(child)));
            return result;
        }
        if (node.isArray()) {
            ArrayNode result = objectMapper.createArrayNode();
            node.forEach(child -> result.add(canonicalJson(child)));
            return result;
        }
        return node;
    }

    private static String jobKey(String group, String name) {
        String normalizedGroup = trimToEmpty(group).replaceAll("^/+|/+$", "");
        return normalizedGroup + "/" + trimToEmpty(name);
    }

    static String normalizeSql(String sql) {
        String normalized = value(sql).replace("\r\n", "\n").replace('\r', '\n');
        String[] lines = normalized.split("\n", -1);
        int end = lines.length;
        while (end > 0 && lines[end - 1].stripTrailing().isEmpty()) end--;
        StringBuilder result = new StringBuilder();
        for (int i = 0; i < end; i++) {
            if (i > 0) result.append('\n');
            result.append(lines[i].stripTrailing());
        }
        return result.toString();
    }

    private JobExportDocument comparisonSnapshot(JobExportDocument document, List<String> permittedTypes) {
        if (document == null || !JobTransferService.DOCUMENT_KIND.equals(document.getKind())
                || !Objects.equals(JobTransferService.SCHEMA_VERSION, document.getSchemaVersion())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "请选择现有“导出作业”功能生成的文件");
        }
        if (document.getJobs() == null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "来源作业定义无效");
        }
        if (document.getJobs().size() > MAX_SOURCE_JOBS) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "来源最多包含 1000 个作业");
        }
        List<JobExportDocument.JobDefinition> comparableJobs = document.getJobs().stream()
                .filter(Objects::nonNull)
                .filter(job -> permittedTypes.contains(normalizeJobType(job.getJobType())))
                .sorted(Comparator
                        .comparing((JobExportDocument.JobDefinition job) -> trimToEmpty(job.getJobGroup()))
                        .thenComparing(job -> trimToEmpty(job.getJobName())))
                .toList();
        if (comparableJobs.stream().anyMatch(job -> !StringUtils.hasText(job.getJobName()))) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "来源包含无效的作业定义");
        }
        if (comparableJobs.stream().map(job -> jobKey(job.getJobGroup(), job.getJobName())).distinct().count()
                != comparableJobs.size()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "来源包含重复的作业名称和目录");
        }
        return JobExportDocument.builder()
                .schemaVersion(JobTransferService.SCHEMA_VERSION)
                .kind(JobTransferService.DOCUMENT_KIND)
                .sourceWorkspaceName(trimToNull(document.getSourceWorkspaceName()))
                .sourceWorkspaceSlug(trimToNull(document.getSourceWorkspaceSlug()))
                .jobs(comparableJobs.stream().map(job -> JobExportDocument.JobDefinition.builder()
                        .jobName(job.getJobName())
                        .jobGroup(job.getJobGroup())
                        .jobType(normalizeJobType(job.getJobType()))
                        .runtimeMode(job.getRuntimeMode())
                        .executionMode(job.getExecutionMode())
                        .content(job.getContent())
                        .shellWorkingDirectory(job.getShellWorkingDirectory())
                        .starrocksStatementType(job.getStarrocksStatementType())
                        .starrocksResultAssertions(job.getStarrocksResultAssertions())
                        .starrocksAssertionLogic(job.getStarrocksAssertionLogic())
                        .generateLineage(job.getGenerateLineage())
                        .mainClass(job.getMainClass())
                        .args(job.getArgs())
                        .jarUri(job.getJarUri())
                        .parallelism(job.getParallelism())
                        .flinkConfig(comparableFlinkConfig(job.getFlinkConfig(), job.getExecutionMode()))
                        .jobManagerMemory(isK8sApplication(job.getExecutionMode()) ? job.getJobManagerMemory() : null)
                        .jobManagerCpu(isK8sApplication(job.getExecutionMode()) ? job.getJobManagerCpu() : null)
                        .taskManagerMemory(isK8sApplication(job.getExecutionMode()) ? job.getTaskManagerMemory() : null)
                        .taskManagerCpu(isK8sApplication(job.getExecutionMode()) ? job.getTaskManagerCpu() : null)
                        .taskSlots(isK8sApplication(job.getExecutionMode()) ? job.getTaskSlots() : null)
                        .build()).toList())
                .build();
    }

    private static String normalizeJobType(String value) {
        return trimToEmpty(value).toUpperCase(Locale.ROOT);
    }

    private static String normalizeRuntimeMode(String value) {
        return trimToEmpty(value).toUpperCase(Locale.ROOT);
    }

    private static String trimToNull(String value) {
        return StringUtils.hasText(value) ? value.trim() : null;
    }

    private static String trimToEmpty(String value) {
        return value == null ? "" : value.trim();
    }

    private static String value(String value) {
        return value == null ? "" : value;
    }
}
