package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.flink.client.FlinkErrorParser;
import com.rayflow.flink.client.FlinkSqlGatewayClient;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.config.properties.RayflowPaimonProperties;
import com.rayflow.server.model.constants.BuiltinResourceNames;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.PaimonCatalog;
import com.rayflow.server.model.response.resource.PaimonTablePreviewResponse;
import com.rayflow.server.support.ThreadSleeper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Locale;

@Service
@RequiredArgsConstructor
public class PaimonCatalogPreviewService {

    private static final int DEFAULT_PREVIEW_LIMIT = 100;
    private static final int MAX_PREVIEW_LIMIT = 200;

    private final PaimonCatalogService paimonCatalogService;
    private final FlinkClusterService flinkClusterService;
    private final RayflowFlinkProperties flinkProperties;
    private final RayflowPaimonProperties paimonProperties;
    private final FlinkSqlGatewayResultParser resultParser;

    public PaimonTablePreviewResponse previewTable(Long catalogId, String databaseName, String tableName, Integer limit) {
        String normalizedDatabase = requireIdentifier(databaseName, "databaseName");
        String normalizedTable = requireIdentifier(tableName, "tableName");
        int normalizedLimit = normalizeLimit(limit);
        QueryResult result = executeCatalogPreviewQuery(
                catalogId,
                normalizedDatabase,
                "SELECT * FROM " + tableIdentifier(normalizedDatabase, normalizedTable) + " LIMIT " + normalizedLimit,
                normalizedLimit
        );
        return PaimonTablePreviewResponse.builder()
                .databaseName(normalizedDatabase)
                .tableName(normalizedTable)
                .columns(result.columns().stream()
                        .map(column -> new PaimonTablePreviewResponse.Column(column.name(), column.type()))
                        .toList())
                .data(result.rows())
                .truncated(result.truncated())
                .build();
    }

    public PaimonTablePreviewResponse queryTable(Long catalogId, String databaseName, String tableName, String sql, Integer limit) {
        String normalizedDatabase = requireIdentifier(databaseName, "databaseName");
        String normalizedTable = requireIdentifier(tableName, "tableName");
        String normalizedSql = validateReadOnlySql(sql);
        int normalizedLimit = normalizeLimit(limit);
        QueryResult result = executeCatalogPreviewQuery(catalogId, normalizedDatabase, normalizedSql, normalizedLimit);
        return PaimonTablePreviewResponse.builder()
                .databaseName(normalizedDatabase)
                .tableName(normalizedTable)
                .columns(result.columns().stream()
                        .map(column -> new PaimonTablePreviewResponse.Column(column.name(), column.type()))
                        .toList())
                .data(result.rows())
                .truncated(result.truncated())
                .build();
    }

    private QueryResult executeCatalogPreviewQuery(Long catalogId, String databaseName, String sql, int maxRows) {
        PaimonCatalog catalog = paimonCatalogService.getRequiredRuntimeCatalog(catalogId);
        FlinkCluster cluster = resolveGatewayRuntime();
        if (cluster.getGatewayAddress() == null || cluster.getGatewayAddress().isBlank()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "内置运行时未配置 SQL Gateway 地址");
        }
        FlinkSqlGatewayClient client = createGatewayClient(cluster);
        String sessionHandle = client.openSession("rayflow-paimon-preview-" + System.currentTimeMillis());
        String operationHandle = null;
        boolean completed = false;
        try {
            List<String> statements = buildSessionStatements(catalog, databaseName, sql);
            for (int i = 0; i < statements.size(); i++) {
                operationHandle = client.executeStatement(sessionHandle, statements.get(i));
                boolean lastStatement = i == statements.size() - 1;
                if (lastStatement) {
                    waitOperationReadable(client, sessionHandle, operationHandle);
                } else {
                    waitOperationFinished(client, sessionHandle, operationHandle);
                }
            }
            if (operationHandle == null) {
                completed = true;
                return new QueryResult(List.of(), List.of(), false);
            }
            QueryResult result = collectResult(client, sessionHandle, operationHandle, maxRows);
            completed = true;
            return result;
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Paimon 预览查询失败: " + e.getMessage());
        } finally {
            if (!completed && operationHandle != null) {
                client.cancelOperation(sessionHandle, operationHandle);
            }
            client.closeSession(sessionHandle);
        }
    }

    private FlinkSqlGatewayClient createGatewayClient(FlinkCluster cluster) {
        int browserReadTimeoutMs = Math.max(
                flinkProperties.restReadTimeoutMs(),
                (int) Math.min(paimonProperties.browser().operationTimeoutMs() + 5000, 120000));
        return new FlinkSqlGatewayClient(
                cluster.getGatewayAddress(),
                flinkProperties.restConnectTimeoutMs(),
                browserReadTimeoutMs);
    }

    private FlinkCluster resolveGatewayRuntime() {
        try {
            return flinkClusterService.getRequiredGlobalByName(BuiltinResourceNames.FLINK_RUNTIME);
        } catch (BusinessException e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "未找到 Paimon 浏览专用内置运行时: " + BuiltinResourceNames.FLINK_RUNTIME);
        }
    }

    private List<String> buildSessionStatements(PaimonCatalog catalog, String databaseName, String sql) {
        List<String> statements = new ArrayList<>();
        statements.add(buildCreateCatalogSql(catalog));
        statements.add("USE CATALOG " + quoteIdentifier(catalog.getCatalogName()));
        statements.add("USE " + quoteIdentifier(databaseName));
        statements.add("SET 'execution.runtime-mode' = 'batch'");
        for (String statement : sql.split(";")) {
            String trimmed = statement.trim();
            if (!trimmed.isEmpty()) {
                statements.add(trimmed);
            }
        }
        return statements;
    }

    private String validateReadOnlySql(String sql) {
        if (sql == null || sql.isBlank()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "SQL 不能为空");
        }
        String normalized = sql.trim();
        if (normalized.length() > 10000) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "SQL 不能超过 10000 个字符");
        }
        if (normalized.endsWith(";")) normalized = normalized.substring(0, normalized.length() - 1).trim();
        if (normalized.contains(";")) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "一次只能执行一条只读 SQL");
        }
        String upper = normalized.toUpperCase(Locale.ROOT);
        if (!(upper.matches("(?s)^(SELECT|WITH|SHOW|DESCRIBE|DESC|EXPLAIN)\\b.*"))) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Paimon 预览仅支持 SELECT、WITH、SHOW、DESCRIBE 和 EXPLAIN 查询");
        }
        return normalized;
    }

    private String buildCreateCatalogSql(PaimonCatalog catalog) {
        Map<String, String> options = new LinkedHashMap<>(paimonCatalogService.readRuntimeOptions(catalog));
        options.put("type", "paimon");
        options.put("warehouse", catalog.getWarehouse());
        if (catalog.getMetastoreType() != null && !catalog.getMetastoreType().isBlank()) {
            options.put("metastore", catalog.getMetastoreType().trim());
        }

        StringBuilder sql = new StringBuilder("CREATE CATALOG ");
        sql.append(quoteIdentifier(catalog.getCatalogName())).append(" WITH (\n");
        int index = 0;
        for (Map.Entry<String, String> entry : options.entrySet()) {
            if (entry.getValue() == null || entry.getValue().isBlank()) {
                continue;
            }
            if (index > 0) {
                sql.append(",\n");
            }
            sql.append("  '").append(escapeSqlLiteral(entry.getKey())).append("' = '")
                    .append(escapeSqlLiteral(entry.getValue())).append("'");
            index++;
        }
        sql.append("\n)");
        return sql.toString();
    }

    private void waitOperationFinished(FlinkSqlGatewayClient client, String sessionHandle, String operationHandle) {
        long deadline = System.currentTimeMillis() + paimonProperties.browser().operationTimeoutMs();
        String status = "PENDING";
        while (System.currentTimeMillis() < deadline) {
            FlinkSqlGatewayClient.OperationStatusDetail detail = client.getOperationStatusDetail(sessionHandle, operationHandle);
            status = detail.status();
            if ("FINISHED".equalsIgnoreCase(status)) {
                return;
            }
            if ("ERROR".equalsIgnoreCase(status) || "CANCELED".equalsIgnoreCase(status)
                    || "TIMEOUT".equalsIgnoreCase(status) || "CLOSED".equalsIgnoreCase(status)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                        "Paimon 浏览查询执行失败，状态为: " + status + "，详情: " + operationFailureDetail(client, sessionHandle, operationHandle, detail.payload()));
            }
            ThreadSleeper.sleepQuietly(300);
        }
        throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "等待 Paimon 浏览查询超时，当前状态为: " + status);
    }

    private void waitOperationReadable(FlinkSqlGatewayClient client, String sessionHandle, String operationHandle) {
        long deadline = System.currentTimeMillis() + paimonProperties.browser().operationTimeoutMs();
        String status = "PENDING";
        while (System.currentTimeMillis() < deadline) {
            FlinkSqlGatewayClient.OperationStatusDetail detail = client.getOperationStatusDetail(sessionHandle, operationHandle);
            status = detail.status();
            if ("RUNNING".equalsIgnoreCase(status) || "FINISHED".equalsIgnoreCase(status)) {
                return;
            }
            if ("ERROR".equalsIgnoreCase(status) || "CANCELED".equalsIgnoreCase(status)
                    || "TIMEOUT".equalsIgnoreCase(status) || "CLOSED".equalsIgnoreCase(status)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                        "Paimon 预览查询执行失败，状态为: " + status + "，详情: " + operationFailureDetail(client, sessionHandle, operationHandle, detail.payload()));
            }
            ThreadSleeper.sleepQuietly(300);
        }
        throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "等待 Paimon 预览查询可读超时，当前状态为: " + status);
    }

    @SuppressWarnings("unchecked")
    private QueryResult collectResult(FlinkSqlGatewayClient client, String sessionHandle, String operationHandle, int maxRows) {
        List<FlinkSqlGatewayResultParser.QueryColumn> columns = new ArrayList<>();
        List<Map<String, Object>> rows = new ArrayList<>();
        boolean truncated = false;
        String token = "0";
        long deadline = System.currentTimeMillis() + paimonProperties.browser().operationTimeoutMs();
        while (token != null && !token.isBlank()) {
            Map<String, Object> page = client.getExecutionResult(sessionHandle, operationHandle, token);
            if (columns.isEmpty()) {
                columns.addAll(resultParser.parseColumns(page));
            }
            Map<String, Object> results = page == null ? null : (Map<String, Object>) page.get("results");
            Object dataObj = results == null ? null : results.get("data");
            int rowCountBeforePage = rows.size();
            if (dataObj instanceof List<?> data) {
                for (Object item : data) {
                    if (rows.size() >= maxRows) {
                        truncated = true;
                        break;
                    }
                    rows.add(resultParser.parseRow(item, columns));
                }
            }
            if (truncated) {
                break;
            }
            String nextToken = resultParser.extractNextResultToken(page);
            if (nextToken != null && !nextToken.isBlank() && !nextToken.equals(token)) {
                token = nextToken;
                continue;
            }
            FlinkSqlGatewayClient.OperationStatusDetail detail = client.getOperationStatusDetail(sessionHandle, operationHandle);
            String status = detail.status();
            if ("FINISHED".equalsIgnoreCase(status)) {
                break;
            }
            if ("ERROR".equalsIgnoreCase(status) || "CANCELED".equalsIgnoreCase(status)
                    || "TIMEOUT".equalsIgnoreCase(status) || "CLOSED".equalsIgnoreCase(status)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                        "Paimon 浏览结果读取失败，状态为: " + status + "，详情: " + operationFailureDetail(client, sessionHandle, operationHandle, detail.payload()));
            }
            if (System.currentTimeMillis() >= deadline) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "等待 Paimon 浏览结果超时，当前状态为: " + status);
            }
            if (rows.size() == rowCountBeforePage) {
                ThreadSleeper.sleepQuietly(300);
            }
        }
        return new QueryResult(columns, rows, truncated);
    }

    private Object operationFailureDetail(FlinkSqlGatewayClient client, String sessionHandle, String operationHandle, Object statusPayload) {
        try {
            Map<String, Object> result = client.getExecutionResult(sessionHandle, operationHandle, "0");
            if (result != null && !result.isEmpty()) {
                return result;
            }
        } catch (Exception e) {
            return statusPayload + "，结果详情读取失败: " + FlinkErrorParser.parse(e);
        }
        return statusPayload;
    }

    private int normalizeLimit(Integer limit) {
        if (limit == null || limit <= 0) {
            return DEFAULT_PREVIEW_LIMIT;
        }
        return Math.min(limit, MAX_PREVIEW_LIMIT);
    }

    private String requireIdentifier(String value, String fieldName) {
        if (value == null || value.isBlank()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), fieldName + " 不能为空");
        }
        return value.trim();
    }

    private String tableIdentifier(String databaseName, String tableName) {
        return quoteIdentifier(databaseName) + "." + quoteIdentifier(tableName);
    }

    private String quoteIdentifier(String value) {
        return "`" + value.replace("`", "``") + "`";
    }

    private String escapeSqlLiteral(String value) {
        return value == null ? "" : value.replace("'", "''");
    }

    private record QueryResult(List<FlinkSqlGatewayResultParser.QueryColumn> columns, List<Map<String, Object>> rows, boolean truncated) {}
}
