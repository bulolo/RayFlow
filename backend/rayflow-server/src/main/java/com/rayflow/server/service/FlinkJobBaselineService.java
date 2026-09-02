package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.FlinkJobBaselineMapper;
import com.rayflow.server.mapper.FlinkJobMapper;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.FlinkJobBaseline;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.request.flink.FlinkJobBaselineRequest;
import com.rayflow.server.model.response.flink.FlinkJobBaselineResponse;
import com.rayflow.server.model.response.flink.FlinkJobComparisonResponse;
import com.rayflow.server.model.response.flink.FlinkJobExportDocument;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeMap;

@Service
@RequiredArgsConstructor
public class FlinkJobBaselineService {
    private static final int MAX_SNAPSHOT_BYTES = 10 * 1024 * 1024;
    private static final String ACTIVE = "ACTIVE";
    private static final String ARCHIVED = "ARCHIVED";
    private static final int RETAINED_BASELINES = 10;
    private static final int MAX_BASELINE_JOBS = 1000;
    private static final String K8S_APPLICATION = "k8s-application";

    private final FlinkJobBaselineMapper baselineMapper;
    private final FlinkJobMapper jobMapper;
    private final TenantAccessService tenantAccessService;
    private final ObjectMapper objectMapper;

    @Transactional
    public FlinkJobBaselineResponse save(FlinkJobBaselineRequest request) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        User user = tenantAccessService.requireCurrentUser();
        FlinkJobExportDocument document = comparisonSnapshot(request.getDocument());
        String json = writeDocument(document);
        if (json.getBytes(StandardCharsets.UTF_8).length > MAX_SNAPSHOT_BYTES) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "生产基线不能超过 10 MB");
        }
        String hash = sha256(json);

        FlinkJobBaseline current = activeEntity(tenantId);
        if (current != null && hash.equals(current.getSnapshotHash())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "上传内容与当前生产基线完全相同");
        }
        baselineMapper.update(null, new LambdaUpdateWrapper<FlinkJobBaseline>()
                .eq(FlinkJobBaseline::getTenantId, tenantId)
                .eq(FlinkJobBaseline::getStatus, ACTIVE)
                .set(FlinkJobBaseline::getStatus, ARCHIVED));

        FlinkJobBaseline baseline = new FlinkJobBaseline();
        baseline.setBaselineName(request.getBaselineName().trim());
        baseline.setSourceFileName(trimToNull(request.getSourceFileName()));
        baseline.setSchemaVersion(document.getSchemaVersion());
        baseline.setSnapshotJson(json);
        baseline.setSnapshotHash(hash);
        baseline.setJobCount(document.getJobs().size());
        baseline.setStatus(ACTIVE);
        baseline.setTenantId(tenantId);
        baseline.setCreatedBy(user.getId());
        baselineMapper.insert(baseline);
        pruneArchivedBaselines(tenantId);
        return FlinkJobBaselineResponse.from(baseline);
    }

    public FlinkJobBaselineResponse active() {
        FlinkJobBaseline baseline = activeEntity(tenantAccessService.requireCurrentTenantId());
        return baseline == null ? null : FlinkJobBaselineResponse.from(baseline);
    }

    public List<FlinkJobBaselineResponse> list() {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        return baselineMapper.selectList(new LambdaQueryWrapper<FlinkJobBaseline>()
                        .eq(FlinkJobBaseline::getTenantId, tenantId)
                        .orderByDesc(FlinkJobBaseline::getCreatedAt, FlinkJobBaseline::getId)
                        .last("LIMIT 10"))
                .stream().map(FlinkJobBaselineResponse::from).toList();
    }

    public FlinkJobComparisonResponse compare(Long baselineId) {
        Tenant localWorkspace = tenantAccessService.requireCurrentTenant();
        Long tenantId = localWorkspace.getId();
        FlinkJobBaseline baseline = required(baselineId, tenantId);
        FlinkJobExportDocument document = readDocument(baseline);
        return compareDocument(localWorkspace, document, baseline);
    }

    public FlinkJobComparisonResponse compareDocument(FlinkJobExportDocument document) {
        return compareDocument(tenantAccessService.requireCurrentTenant(), comparisonSnapshot(document, true), null);
    }

    private FlinkJobComparisonResponse compareDocument(Tenant localWorkspace, FlinkJobExportDocument document,
                                                        FlinkJobBaseline baseline) {
        Long tenantId = localWorkspace.getId();
        boolean includesSettings = FlinkJobTransferService.DOCUMENT_KIND.equals(document.getKind())
                && Objects.equals(FlinkJobTransferService.SCHEMA_VERSION, document.getSchemaVersion());
        List<FlinkJob> localJobs = jobMapper.selectList(new LambdaQueryWrapper<FlinkJob>()
                .select(FlinkJob::getId, FlinkJob::getJobName, FlinkJob::getJobGroup, FlinkJob::getContent,
                        FlinkJob::getJobType, FlinkJob::getMainClass, FlinkJob::getArgs, FlinkJob::getJarUri,
                        FlinkJob::getParallelism, FlinkJob::getFlinkConfig, FlinkJob::getJobManagerMemory,
                        FlinkJob::getJobManagerCpu, FlinkJob::getTaskManagerMemory, FlinkJob::getTaskManagerCpu,
                        FlinkJob::getTaskSlots, FlinkJob::getExecutionMode)
                .eq(FlinkJob::getTenantId, tenantId)
                .in(FlinkJob::getJobType, "SQL", "JAR")
                .orderByAsc(FlinkJob::getJobGroup, FlinkJob::getJobName));

        Map<String, FlinkJobExportDocument.JobDefinition> productionByKey = new LinkedHashMap<>();
        for (FlinkJobExportDocument.JobDefinition job : document.getJobs()) {
            if (job != null) {
                productionByKey.putIfAbsent(jobKey(job.getJobGroup(), job.getJobName()), job);
            }
        }

        List<FlinkJobComparisonResponse.ComparisonItem> items = new ArrayList<>();
        for (FlinkJob local : localJobs) {
            String key = jobKey(local.getJobGroup(), local.getJobName());
            FlinkJobExportDocument.JobDefinition production = productionByKey.remove(key);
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
                    local.getExecutionMode(), production == null ? null : production.getExecutionMode(),
                    local.getJobType(), production == null ? null : production.getJobType(),
                    jarConfig(local), production == null ? null : jarConfig(production)));
        }
        for (Map.Entry<String, FlinkJobExportDocument.JobDefinition> entry : productionByKey.entrySet()) {
            FlinkJobExportDocument.JobDefinition production = entry.getValue();
            items.add(item(entry.getKey(), "PROD_ONLY", null, production.getJobName(), production.getJobGroup(),
                    List.of(), null, value(production.getContent()), null, production.getParallelism(), null,
                    comparableFlinkConfig(production.getFlinkConfig(), production.getExecutionMode()), null,
                    flinkResources(production), null, production.getExecutionMode(), null,
                    production.getJobType(), null, jarConfig(production)));
        }

        Map<String, Long> counts = new LinkedHashMap<>();
        for (String status : List.of("CHANGED", "TEST_ONLY", "PROD_ONLY", "IDENTICAL")) {
            counts.put(status, items.stream().filter(item -> status.equals(item.getStatus())).count());
        }
        return FlinkJobComparisonResponse.builder()
                .baseline(baseline == null ? null : FlinkJobBaselineResponse.from(baseline))
                .localWorkspaceName(localWorkspace.getTenantName())
                .productionWorkspaceName(trimToNull(document.getSourceWorkspaceName()))
                .counts(counts)
                .items(items)
                .build();
    }

    private FlinkJobBaseline activeEntity(Long tenantId) {
        return baselineMapper.selectOne(new LambdaQueryWrapper<FlinkJobBaseline>()
                .eq(FlinkJobBaseline::getTenantId, tenantId)
                .eq(FlinkJobBaseline::getStatus, ACTIVE)
                .orderByDesc(FlinkJobBaseline::getCreatedAt)
                .last("LIMIT 1"));
    }

    private FlinkJobBaseline required(Long id, Long tenantId) {
        FlinkJobBaseline baseline = baselineMapper.selectOne(new LambdaQueryWrapper<FlinkJobBaseline>()
                .eq(FlinkJobBaseline::getId, id)
                .eq(FlinkJobBaseline::getTenantId, tenantId)
                .last("LIMIT 1"));
        if (baseline == null) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "未找到生产对比基线");
        }
        return baseline;
    }

    private void pruneArchivedBaselines(Long tenantId) {
        List<Long> retainedIds = baselineMapper.selectList(new LambdaQueryWrapper<FlinkJobBaseline>()
                        .select(FlinkJobBaseline::getId)
                        .eq(FlinkJobBaseline::getTenantId, tenantId)
                        .orderByDesc(FlinkJobBaseline::getCreatedAt, FlinkJobBaseline::getId)
                        .last("LIMIT " + RETAINED_BASELINES))
                .stream().map(FlinkJobBaseline::getId).toList();
        if (!retainedIds.isEmpty()) {
            baselineMapper.delete(new LambdaQueryWrapper<FlinkJobBaseline>()
                    .eq(FlinkJobBaseline::getTenantId, tenantId)
                    .eq(FlinkJobBaseline::getStatus, ARCHIVED)
                    .notIn(FlinkJobBaseline::getId, retainedIds));
        }
    }

    private static FlinkJobComparisonResponse.ComparisonItem item(String key, String status, Long localJobId,
                                                                   String jobName, String jobGroup,
                                                                   List<String> differences,
                                                                   String localSql, String productionSql,
                                                                   Integer localParallelism, Integer productionParallelism,
                                                                   String localFlinkConfig, String productionFlinkConfig,
                                                                   String localFlinkResources, String productionFlinkResources,
                                                                   String localExecutionMode, String productionExecutionMode,
                                                                   String localJobType, String productionJobType,
                                                                   String localJarConfig, String productionJarConfig) {
        return FlinkJobComparisonResponse.ComparisonItem.builder()
                .key(key).status(status).localJobId(localJobId).jobName(jobName).jobGroup(jobGroup)
                .localJobType(localJobType).productionJobType(productionJobType)
                .differences(differences).localSql(localSql).productionSql(productionSql)
                .localJarConfig(localJarConfig).productionJarConfig(productionJarConfig)
                .localParallelism(localParallelism).productionParallelism(productionParallelism)
                .localFlinkConfig(localFlinkConfig).productionFlinkConfig(productionFlinkConfig)
                .localFlinkResources(localFlinkResources).productionFlinkResources(productionFlinkResources)
                .localExecutionMode(localExecutionMode).productionExecutionMode(productionExecutionMode).build();
    }

    private List<String> differences(FlinkJob local, FlinkJobExportDocument.JobDefinition production,
                                     boolean includesSettings) {
        List<String> differences = new ArrayList<>();
        boolean sameJobType = Objects.equals(normalizeJobType(local.getJobType()), normalizeJobType(production.getJobType()));
        if (!sameJobType) {
            differences.add("JOB_TYPE");
        } else if ("SQL".equals(normalizeJobType(local.getJobType()))
                && !Objects.equals(normalizeSql(local.getContent()), normalizeSql(production.getContent()))) {
            differences.add("SQL");
        } else if ("JAR".equals(normalizeJobType(local.getJobType())) && !sameJarConfig(local, production)) {
            differences.add("JAR");
        }
        if (includesSettings && !Objects.equals(local.getParallelism(), production.getParallelism())) {
            differences.add("PARALLELISM");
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

    private String flinkResources(FlinkJob job) {
        return writeComparableJson(flinkResourceValues(job));
    }

    private String flinkResources(FlinkJobExportDocument.JobDefinition job) {
        return writeComparableJson(flinkResourceValues(job));
    }

    private String jarConfig(FlinkJob job) {
        return writeComparableJson(jarConfigValues(
                job.getContent(), job.getMainClass(), job.getArgs(), job.getJarUri()));
    }

    private String jarConfig(FlinkJobExportDocument.JobDefinition job) {
        return writeComparableJson(jarConfigValues(
                job.getContent(), job.getMainClass(), job.getArgs(), job.getJarUri()));
    }

    private boolean sameJarConfig(FlinkJob local, FlinkJobExportDocument.JobDefinition production) {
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

    private static Map<String, Object> flinkResourceValues(FlinkJob job) {
        Map<String, Object> values = new LinkedHashMap<>();
        if (!isK8sApplication(job.getExecutionMode())) return values;
        values.put("jobManagerMemory", job.getJobManagerMemory());
        values.put("jobManagerCpu", job.getJobManagerCpu());
        values.put("taskManagerMemory", job.getTaskManagerMemory());
        values.put("taskManagerCpu", job.getTaskManagerCpu());
        values.put("taskSlots", job.getTaskSlots());
        return values;
    }

    private static Map<String, Object> flinkResourceValues(FlinkJobExportDocument.JobDefinition job) {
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
                Set<String> controlledKeys = FlinkJobDefinitionPolicy.controlledFlinkConfigKeys(executionMode);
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

    private FlinkJobExportDocument comparisonSnapshot(FlinkJobExportDocument document) {
        return comparisonSnapshot(document, false);
    }

    private FlinkJobExportDocument comparisonSnapshot(FlinkJobExportDocument document, boolean allowEmpty) {
        if (document == null || !FlinkJobTransferService.DOCUMENT_KIND.equals(document.getKind())
                || !Objects.equals(FlinkJobTransferService.SCHEMA_VERSION, document.getSchemaVersion())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "请选择现有“导出作业”功能生成的文件");
        }
        if (document.getJobs() == null || (!allowEmpty && document.getJobs().isEmpty())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "生产导出文件中没有作业");
        }
        if (document.getJobs().size() > MAX_BASELINE_JOBS) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "生产基线最多包含 1000 个作业");
        }
        List<FlinkJobExportDocument.JobDefinition> comparableJobs = document.getJobs().stream()
                .filter(Objects::nonNull)
                .filter(job -> allowEmpty
                        ? "SQL".equalsIgnoreCase(job.getJobType()) || "JAR".equalsIgnoreCase(job.getJobType())
                        : "SQL".equalsIgnoreCase(job.getJobType()))
                .sorted(Comparator
                        .comparing((FlinkJobExportDocument.JobDefinition job) -> trimToEmpty(job.getJobGroup()))
                        .thenComparing(job -> trimToEmpty(job.getJobName())))
                .toList();
        if (!allowEmpty && comparableJobs.isEmpty()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "生产导出文件中没有 SQL 作业");
        }
        if (comparableJobs.stream().anyMatch(job -> !StringUtils.hasText(job.getJobName()))) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "来源包含无效的作业定义");
        }
        if (comparableJobs.stream().map(job -> jobKey(job.getJobGroup(), job.getJobName())).distinct().count()
                != comparableJobs.size()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "来源包含重复的作业名称和目录");
        }
        return FlinkJobExportDocument.builder()
                .schemaVersion(FlinkJobTransferService.SCHEMA_VERSION)
                .kind(FlinkJobTransferService.DOCUMENT_KIND)
                .sourceWorkspaceName(trimToNull(document.getSourceWorkspaceName()))
                .sourceWorkspaceSlug(trimToNull(document.getSourceWorkspaceSlug()))
                .jobs(comparableJobs.stream().map(job -> FlinkJobExportDocument.JobDefinition.builder()
                        .jobName(job.getJobName())
                        .jobGroup(job.getJobGroup())
                        .jobType(normalizeJobType(job.getJobType()))
                        .executionMode(job.getExecutionMode())
                        .content(job.getContent())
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

    private String writeDocument(FlinkJobExportDocument document) {
        try {
            return objectMapper.writeValueAsString(document);
        } catch (JsonProcessingException exception) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "生产作业定义无法序列化");
        }
    }

    private FlinkJobExportDocument readDocument(FlinkJobBaseline baseline) {
        try {
            return objectMapper.readValue(baseline.getSnapshotJson(), FlinkJobExportDocument.class);
        } catch (JsonProcessingException exception) {
            throw new BusinessException(ResultCode.INTERNAL_ERROR.getCode(), "生产基线内容损坏，无法读取");
        }
    }

    private static String sha256(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException(exception);
        }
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
