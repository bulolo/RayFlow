package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.FlinkJobBaselineMapper;
import com.rayflow.server.mapper.FlinkJobMapper;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.FlinkJobBaseline;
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
import java.util.Map;
import java.util.Objects;

@Service
@RequiredArgsConstructor
public class FlinkJobBaselineService {
    private static final int MAX_SNAPSHOT_BYTES = 10 * 1024 * 1024;
    private static final String ACTIVE = "ACTIVE";
    private static final String ARCHIVED = "ARCHIVED";
    private static final int RETAINED_BASELINES = 10;
    private static final int MAX_BASELINE_JOBS = 1000;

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
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        FlinkJobBaseline baseline = required(baselineId, tenantId);
        FlinkJobExportDocument document = readDocument(baseline);
        boolean includesSettings = FlinkJobTransferService.DOCUMENT_KIND.equals(document.getKind())
                && Objects.equals(FlinkJobTransferService.SCHEMA_VERSION, document.getSchemaVersion());
        List<FlinkJob> localJobs = jobMapper.selectList(new LambdaQueryWrapper<FlinkJob>()
                .select(FlinkJob::getId, FlinkJob::getJobName, FlinkJob::getJobGroup, FlinkJob::getContent,
                        FlinkJob::getParallelism, FlinkJob::getFlinkConfig)
                .eq(FlinkJob::getTenantId, tenantId)
                .eq(FlinkJob::getJobType, "SQL")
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
                    production == null ? null : production.getParallelism(), value(local.getFlinkConfig()),
                    production == null ? null : value(production.getFlinkConfig())));
        }
        for (Map.Entry<String, FlinkJobExportDocument.JobDefinition> entry : productionByKey.entrySet()) {
            FlinkJobExportDocument.JobDefinition production = entry.getValue();
            items.add(item(entry.getKey(), "PROD_ONLY", null, production.getJobName(), production.getJobGroup(),
                    List.of(), null, value(production.getContent()), null, production.getParallelism(), null,
                    value(production.getFlinkConfig())));
        }

        Map<String, Long> counts = new LinkedHashMap<>();
        for (String status : List.of("CHANGED", "TEST_ONLY", "PROD_ONLY", "IDENTICAL")) {
            counts.put(status, items.stream().filter(item -> status.equals(item.getStatus())).count());
        }
        return FlinkJobComparisonResponse.builder()
                .baseline(FlinkJobBaselineResponse.from(baseline))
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
                                                                   String localFlinkConfig, String productionFlinkConfig) {
        return FlinkJobComparisonResponse.ComparisonItem.builder()
                .key(key).status(status).localJobId(localJobId).jobName(jobName).jobGroup(jobGroup)
                .differences(differences).localSql(localSql).productionSql(productionSql)
                .localParallelism(localParallelism).productionParallelism(productionParallelism)
                .localFlinkConfig(localFlinkConfig).productionFlinkConfig(productionFlinkConfig).build();
    }

    private List<String> differences(FlinkJob local, FlinkJobExportDocument.JobDefinition production,
                                     boolean includesSettings) {
        List<String> differences = new ArrayList<>();
        if (!Objects.equals(normalizeSql(local.getContent()), normalizeSql(production.getContent()))) {
            differences.add("SQL");
        }
        if (includesSettings && !Objects.equals(local.getParallelism(), production.getParallelism())) {
            differences.add("PARALLELISM");
        }
        if (includesSettings && !sameFlinkConfig(local.getFlinkConfig(), production.getFlinkConfig())) {
            differences.add("FLINK_CONFIG");
        }
        return differences;
    }

    private boolean sameFlinkConfig(String left, String right) {
        try {
            return Objects.equals(
                    StringUtils.hasText(left) ? objectMapper.readTree(left) : objectMapper.createObjectNode(),
                    StringUtils.hasText(right) ? objectMapper.readTree(right) : objectMapper.createObjectNode());
        } catch (JsonProcessingException exception) {
            return Objects.equals(value(left).trim(), value(right).trim());
        }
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
        if (document == null || !FlinkJobTransferService.DOCUMENT_KIND.equals(document.getKind())
                || !Objects.equals(FlinkJobTransferService.SCHEMA_VERSION, document.getSchemaVersion())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "请选择现有“导出作业”功能生成的文件");
        }
        if (document.getJobs() == null || document.getJobs().isEmpty()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "生产导出文件中没有作业");
        }
        if (document.getJobs().size() > MAX_BASELINE_JOBS) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "生产基线最多包含 1000 个作业");
        }
        List<FlinkJobExportDocument.JobDefinition> sqlJobs = document.getJobs().stream()
                .filter(Objects::nonNull)
                .filter(job -> "SQL".equalsIgnoreCase(job.getJobType()))
                .sorted(Comparator
                        .comparing((FlinkJobExportDocument.JobDefinition job) -> trimToEmpty(job.getJobGroup()))
                        .thenComparing(job -> trimToEmpty(job.getJobName())))
                .toList();
        if (sqlJobs.isEmpty()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "生产导出文件中没有 SQL 作业");
        }
        if (sqlJobs.stream().anyMatch(job -> !StringUtils.hasText(job.getJobName()))) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "生产基线包含无效的 SQL 作业定义");
        }
        return FlinkJobExportDocument.builder()
                .schemaVersion(FlinkJobTransferService.SCHEMA_VERSION)
                .kind(FlinkJobTransferService.DOCUMENT_KIND)
                .jobs(sqlJobs.stream().map(job -> FlinkJobExportDocument.JobDefinition.builder()
                        .jobName(job.getJobName())
                        .jobGroup(job.getJobGroup())
                        .jobType("SQL")
                        .content(job.getContent())
                        .parallelism(job.getParallelism())
                        .flinkConfig(job.getFlinkConfig())
                        .build()).toList())
                .build();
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
