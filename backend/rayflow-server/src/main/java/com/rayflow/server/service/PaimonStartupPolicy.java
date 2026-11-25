package com.rayflow.server.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.service.lineage.FlinkSqlLineageExtractor;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

@Component
@RequiredArgsConstructor
class PaimonStartupPolicy {

    private final ObjectMapper objectMapper;

    record Options(String mode, Long timestampMillis, Long snapshotId, String tableOverridesJson) {
        static final Options NONE = new Options(null, null, null, null);
    }

    record TableOverride(String table, String mode, Long timestampMillis, Long snapshotId) {
    }

    void applySqlSettings(Job job, Options options, List<TableOverride> tableOverrides) {
        applyGatewaySettings(job, options.mode(), options.timestampMillis(), options.snapshotId());
        applyTableSettings(job, tableOverrides);
    }

    void applyRunnerArguments(Job runtimeJob, Options options) {
        String mode = options.mode();
        if (mode != null && !mode.isBlank() && !"default".equalsIgnoreCase(mode.trim())
                && "SQL".equalsIgnoreCase(runtimeJob.getJobType())
                && !"SQL_GATEWAY".equalsIgnoreCase(runtimeJob.getSubmitType())) {
            runtimeJob.setArgs(appendRunnerArgument(runtimeJob.getArgs(), "--paimon-startup-mode", mode));
            if (options.timestampMillis() != null) runtimeJob.setArgs(appendRunnerArgument(runtimeJob.getArgs(), "--paimon-startup-timestamp-millis", options.timestampMillis()));
            if (options.snapshotId() != null) runtimeJob.setArgs(appendRunnerArgument(runtimeJob.getArgs(), "--paimon-startup-snapshot-id", options.snapshotId()));
        }
    }

    List<TableOverride> validate(Job job, String savepointPath, Options options) {
        String mode = options.mode();
        Long timestampMillis = options.timestampMillis();
        Long snapshotId = options.snapshotId();
        List<TableOverride> tableOverrides = parseTableOverrides(options.tableOverridesJson());
        if (!tableOverrides.isEmpty()) {
            if (StringUtils.hasText(mode)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "不能同时设置作业级时间戳和表级 Paimon 启动模式");
            }
            if (!"SQL".equalsIgnoreCase(job.getJobType())) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Paimon 启动模式目前仅支持 Flink SQL 作业");
            }
            if (StringUtils.hasText(savepointPath)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "不能同时选择 Savepoint 恢复和 Paimon 启动模式");
            }
            Set<String> paimonSources = FlinkSqlLineageExtractor.extract(job.getContent()).stream()
                    .filter(edge -> "Paimon".equalsIgnoreCase(edge.sourceType())
                            || edge.sourceTable().toLowerCase(Locale.ROOT).startsWith("paimon."))
                    .map(edge -> edge.sourceTable().toLowerCase(Locale.ROOT))
                    .collect(Collectors.toSet());
            for (TableOverride override : tableOverrides) {
                if (!paimonSources.contains(override.table().toLowerCase(Locale.ROOT))) {
                    throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "未在作业 SQL 中识别到 Paimon 源表：" + override.table());
                }
            }
        }
        if (!StringUtils.hasText(mode)) {
            if (timestampMillis != null || snapshotId != null) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "选择 Paimon 启动模式后才能设置时间戳或 Snapshot ID");
            }
            return tableOverrides;
        }
        String normalizedMode = mode.trim().toLowerCase(Locale.ROOT);
        if (!Set.of("default", "latest-full", "latest", "from-timestamp", "from-snapshot", "from-snapshot-full").contains(normalizedMode)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "不支持的 Paimon 启动模式");
        }
        if ("from-timestamp".equals(normalizedMode) && timestampMillis == null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "from-timestamp 模式需要提供时间戳");
        }
        if (!"from-timestamp".equals(normalizedMode) && timestampMillis != null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "只有 from-timestamp 模式可以设置时间戳");
        }
        if (timestampMillis != null && timestampMillis < 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Paimon 启动时间戳不能早于 Unix 纪元");
        }
        if (("from-snapshot".equals(normalizedMode) || "from-snapshot-full".equals(normalizedMode))
                && (snapshotId == null || snapshotId < 1)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), normalizedMode + " 模式需要有效的 Snapshot ID");
        }
        if (snapshotId != null && snapshotId < 1) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Snapshot ID 必须大于 0");
        }
        if (!"from-snapshot".equals(normalizedMode) && !"from-snapshot-full".equals(normalizedMode) && snapshotId != null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "只有 from-snapshot 和 from-snapshot-full 模式可以设置 Snapshot ID");
        }
        if (!"SQL".equalsIgnoreCase(job.getJobType())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Paimon 启动模式目前仅支持 Flink SQL 作业");
        }
        if (StringUtils.hasText(savepointPath)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "不能同时选择 Savepoint 恢复和 Paimon 启动模式");
        }
        return tableOverrides;
    }

    private void applyGatewaySettings(Job job, String mode, Long timestampMillis, Long snapshotId) {
        if (!StringUtils.hasText(mode) || "default".equalsIgnoreCase(mode.trim()) || !"SQL".equalsIgnoreCase(job.getJobType())
                || !"SQL_GATEWAY".equalsIgnoreCase(job.getSubmitType())) return;
        String normalizedMode = mode.trim().toLowerCase(Locale.ROOT);
        StringBuilder override = new StringBuilder("SET 'scan.mode' = '").append(normalizedMode).append("';");
        if (timestampMillis != null) override.append("\nSET 'scan.timestamp-millis' = '").append(timestampMillis).append("';");
        if (snapshotId != null) override.append("\nSET 'scan.snapshot-id' = '").append(snapshotId).append("';");
        String content = job.getContent() == null ? "" : job.getContent().trim();
        job.setContent(content.isEmpty() ? override.toString() : override + "\n\n" + content);
    }

    private List<TableOverride> parseTableOverrides(String json) {
        if (!StringUtils.hasText(json)) return List.of();
        try {
            List<TableOverride> overrides = objectMapper.readValue(
                    json, new TypeReference<List<TableOverride>>() {});
            if (overrides == null) return List.of();
            Set<String> seenTables = new HashSet<>();
            for (TableOverride override : overrides) {
                if (override == null || !StringUtils.hasText(override.table()) || !StringUtils.hasText(override.mode())) {
                    throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Paimon 表级启动设置缺少表名或 scan.mode");
                }
                String table = override.table().trim();
                String[] parts = table.split("\\.", -1);
                if (parts.length != 3 || Arrays.stream(parts).anyMatch(part -> !part.matches("[\\p{L}_][\\p{L}\\p{N}_$-]*"))) {
                    throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Paimon 表名必须是 catalog.database.table 格式：" + table);
                }
                if (!seenTables.add(table.toLowerCase(Locale.ROOT))) {
                    throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Paimon 表不能重复设置：" + table);
                }
                String mode = override.mode().trim().toLowerCase(Locale.ROOT);
                if (!Set.of("latest-full", "latest", "from-timestamp", "from-snapshot", "from-snapshot-full").contains(mode)) {
                    throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "不支持的 Paimon scan.mode：" + mode);
                }
                if ("from-timestamp".equals(mode)) {
                    if (override.timestampMillis() == null || override.timestampMillis() < 0 || override.snapshotId() != null) {
                        throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), table + " 的 from-timestamp 设置无效");
                    }
                } else if (override.timestampMillis() != null) {
                    throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), table + " 只有 from-timestamp 模式可设置时间戳");
                }
                if ("from-snapshot".equals(mode) || "from-snapshot-full".equals(mode)) {
                    if (override.snapshotId() == null || override.snapshotId() < 1) {
                        throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), table + " 需要有效的 Snapshot ID");
                    }
                } else if (override.snapshotId() != null) {
                    throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), table + " 只有 from-snapshot 模式可设置 Snapshot ID");
                }
            }
            return overrides;
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Paimon 表级启动设置格式无效");
        }
    }

    private void applyTableSettings(Job job, List<TableOverride> overrides) {
        if (!"SQL".equalsIgnoreCase(job.getJobType())) return;
        if (overrides.isEmpty()) return;
        StringBuilder statements = new StringBuilder();
        for (TableOverride override : overrides) {
            String prefix = "paimon." + override.table() + ".scan.";
            appendSetStatement(statements, prefix + "mode", override.mode());
            if (override.timestampMillis() != null) appendSetStatement(statements, prefix + "timestamp-millis", override.timestampMillis().toString());
            if (override.snapshotId() != null) appendSetStatement(statements, prefix + "snapshot-id", override.snapshotId().toString());
        }
        String content = job.getContent() == null ? "" : job.getContent().trim();
        job.setContent(content.isEmpty() ? statements.toString() : statements + "\n\n" + content);
    }

    private void appendSetStatement(StringBuilder sql, String key, String value) {
        if (sql.length() > 0) sql.append('\n');
        sql.append("SET '").append(key).append("' = '").append(value).append("';");
    }

    private static String appendRunnerArgument(String args, String name, Object value) {
        String existing = args == null ? "" : args.trim();
        return (existing.isEmpty() ? "" : existing + " ") + name + " " + value;
    }
}
