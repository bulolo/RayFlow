package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.flink.client.FlinkSqlGatewayClient;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.dto.FlinkSqlPreviewRequest;
import com.rayflow.server.model.dto.FlinkSqlPreviewResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

@Slf4j
@Service
@RequiredArgsConstructor
public class FlinkSqlPreviewService {

    private static final int DEFAULT_PREVIEW_LIMIT = 50;
    private static final int MAX_PREVIEW_LIMIT = 200;

    private final FlinkClusterService flinkClusterService;

    @Value("${rayflow.flink.rest-connect-timeout-ms:3000}")
    private int connectTimeoutMs;

    @Value("${rayflow.flink.rest-read-timeout-ms:10000}")
    private int readTimeoutMs;

    @SuppressWarnings("unchecked")
    public FlinkSqlPreviewResponse executePreview(FlinkSqlPreviewRequest request) {
        FlinkCluster cluster = flinkClusterService.getRequired(request.getClusterId());
        if (cluster.getGatewayAddress() == null || cluster.getGatewayAddress().isBlank()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "该集群未配置 SQL Gateway，无法运行 SQL 调试");
        }

        // 解析并清理 SQL
        List<String> rawStatements = splitStatements(request.getSql());
        List<String> cleanStatements = new ArrayList<>();
        for (String stmt : rawStatements) {
            String clean = cleanStatement(stmt);
            if (!clean.isEmpty()) {
                cleanStatements.add(clean);
            }
        }

        if (cleanStatements.isEmpty()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "SQL 内容不能为空");
        }

        // 校验最后一条语句必须是 SELECT
        String lastStmt = cleanStatements.get(cleanStatements.size() - 1);
        if (!lastStmt.toUpperCase(Locale.ROOT).startsWith("SELECT")) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "SQL 调试功能仅支持执行 SELECT 查询，请确保最后一条语句为 SELECT 查询");
        }

        FlinkSqlGatewayClient client = new FlinkSqlGatewayClient(cluster.getGatewayAddress(), connectTimeoutMs, readTimeoutMs);
        String sessionHandle = null;
        String selectOpHandle = null;

        List<FlinkSqlPreviewResponse.ColumnInfo> columns = new ArrayList<>();
        List<Map<String, Object>> data = new ArrayList<>();

        try {
            sessionHandle = client.openSession("rayflow-sql-preview-" + System.currentTimeMillis());
            executePipelineNameSet(client, sessionHandle, request.getJobName());

            // 1. 同步执行除了最后一条 SELECT 以外的前置 DDL / SET 语句
            for (int i = 0; i < cleanStatements.size() - 1; i++) {
                String ddl = cleanStatements.get(i);
                log.info("SQL Preview Service: executing pre-statement: {}", ddl);
                String op = client.executeStatement(sessionHandle, ddl);
                waitOperationFinished(client, sessionHandle, op, 30000);
            }

            // 2. 提交最后的 SELECT 语句
            log.info("SQL Preview Service: submitting select query: {}", lastStmt);
            selectOpHandle = client.executeStatement(sessionHandle, lastStmt);

            // 3. 轮询等待其处于 RUNNING 或者是 FINISHED 状态
            waitOperationActive(client, sessionHandle, selectOpHandle, 30000);

            // 4. 分页获取查询结果
            int targetLimit = normalizeLimit(request.getLimit());
            String nextToken = "0";
            boolean columnInitialized = false;
            int collectedCount = 0;
            long fetchStart = System.currentTimeMillis();

            while (nextToken != null && collectedCount < targetLimit && System.currentTimeMillis() - fetchStart < 30000) {
                Map<String, Object> resultResponse = client.getExecutionResult(sessionHandle, selectOpHandle, nextToken);
                if (resultResponse == null) {
                    break;
                }

                String resultType = String.valueOf(resultResponse.getOrDefault("resultType", ""));
                if ("NOT_READY".equalsIgnoreCase(resultType)) {
                    sleepQuietly(500);
                    continue;
                }

                Map<String, Object> results = (Map<String, Object>) resultResponse.get("results");
                if (results == null) {
                    if ("EOS".equalsIgnoreCase(resultType)) {
                        break;
                    }
                    sleepQuietly(500);
                    break;
                }

                // 初始化列名称定义 (仅做一次)
                if (!columnInitialized) {
                    List<Map<String, Object>> rawColumns = (List<Map<String, Object>>) results.get("columns");
                    if (rawColumns != null) {
                        for (Map<String, Object> col : rawColumns) {
                            columns.add(new FlinkSqlPreviewResponse.ColumnInfo(
                                    String.valueOf(col.get("name")),
                                    String.valueOf(col.get("type"))
                            ));
                        }
                        columnInitialized = true;
                    }
                }

                // 转换并搜集行数据
                List<Map<String, Object>> rawData = (List<Map<String, Object>>) results.get("data");
                if (rawData != null && !rawData.isEmpty()) {
                    for (Map<String, Object> row : rawData) {
                        List<Object> fields = (List<Object>) row.get("fields");
                        if (fields != null) {
                            Map<String, Object> record = new LinkedHashMap<>();
                            for (int i = 0; i < Math.min(fields.size(), columns.size()); i++) {
                                record.put(columns.get(i).getName(), fields.get(i));
                            }
                            data.add(record);
                            collectedCount++;
                            if (collectedCount >= targetLimit) {
                                break;
                            }
                        }
                    }
                }

                // 解析下一页数据 token
                String nextResultUri = (String) resultResponse.get("nextResultUri");
                if (nextResultUri != null && !nextResultUri.isBlank()) {
                    int lastSlash = nextResultUri.lastIndexOf('/');
                    if (lastSlash >= 0) {
                        nextToken = nextResultUri.substring(lastSlash + 1);
                    } else {
                        nextToken = null;
                    }
                } else {
                    nextToken = null;
                }

                // 若当前分页暂无新数据但仍有下文，微调休眠
                if ((rawData == null || rawData.isEmpty()) && nextToken != null) {
                    sleepQuietly(500);
                }
            }

            return new FlinkSqlPreviewResponse(columns, data);

        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            log.error("Failed to run SQL preview query: {}", e.getMessage());
            throw new BusinessException(
                    ResultCode.BAD_REQUEST.getCode(),
                    "SQL 调试执行失败，请确认 SQL Gateway 已启动且集群已配置正确地址: " + e.getMessage());
        } finally {
            // 5. 务必取消运行中的 SELECT 查询作业以立刻关闭 Flink 任务、退还 Slot 资源
            if (selectOpHandle != null) {
                try {
                    client.cancelOperation(sessionHandle, selectOpHandle);
                } catch (Exception e) {
                    log.warn("Failed to cancel preview operation: {}", e.getMessage());
                }
            }
            if (sessionHandle != null) {
                client.closeSession(sessionHandle);
            }
        }
    }

    private int normalizeLimit(Integer limit) {
        if (limit == null || limit <= 0) {
            return DEFAULT_PREVIEW_LIMIT;
        }
        return Math.min(limit, MAX_PREVIEW_LIMIT);
    }

    private void executePipelineNameSet(FlinkSqlGatewayClient client, String sessionHandle, String jobName) {
        String normalizedJobName = jobName == null || jobName.isBlank() ? "rayflow-sql-preview" : jobName.trim();
        String statement = "SET 'pipeline.name' = '" + escapeSqlLiteral(normalizedJobName) + "'";
        String opHandle = client.executeStatement(sessionHandle, statement);
        waitOperationFinished(client, sessionHandle, opHandle, 30000);
    }

    private String escapeSqlLiteral(String value) {
        return value.replace("'", "''");
    }

    private void sleepQuietly(long millis) {
        try {
            Thread.sleep(millis);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    private void waitOperationFinished(FlinkSqlGatewayClient client, String sessionHandle, String opHandle, long timeoutMs) {
        long start = System.currentTimeMillis();
        String status = "RUNNING";
        while (System.currentTimeMillis() - start < timeoutMs) {
            status = client.getOperationStatus(sessionHandle, opHandle);
            if ("FINISHED".equalsIgnoreCase(status)) {
                return;
            }
            if ("ERROR".equalsIgnoreCase(status) || "CANCELED".equalsIgnoreCase(status) || "TIMEOUT".equalsIgnoreCase(status)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "前置配置/定义 SQL 执行失败，状态为: " + status);
            }
            try {
                Thread.sleep(500);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "SQL 提交流程被中断");
            }
        }
        throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "等待前置 SQL 执行超时，状态为: " + status);
    }

    private void waitOperationActive(FlinkSqlGatewayClient client, String sessionHandle, String opHandle, long timeoutMs) {
        long start = System.currentTimeMillis();
        String status = "INITIALIZED";
        while (System.currentTimeMillis() - start < timeoutMs) {
            status = client.getOperationStatus(sessionHandle, opHandle);
            if ("RUNNING".equalsIgnoreCase(status) || "FINISHED".equalsIgnoreCase(status)) {
                return;
            }
            if ("ERROR".equalsIgnoreCase(status) || "CANCELED".equalsIgnoreCase(status) || "TIMEOUT".equalsIgnoreCase(status)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "SELECT 作业提交运行失败，状态为: " + status);
            }
            try {
                Thread.sleep(500);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "SQL 提交流程被中断");
            }
        }
        throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "等待 Flink 运行查询作业超时，状态为: " + status);
    }

    private List<String> splitStatements(String sql) {
        List<String> statements = new ArrayList<>();
        StringBuilder sb = new StringBuilder();
        boolean inSingleQuote = false;
        boolean inDoubleQuote = false;
        for (int i = 0; i < sql.length(); i++) {
            char c = sql.charAt(i);
            if (c == '\'' && !inDoubleQuote) {
                inSingleQuote = !inSingleQuote;
            } else if (c == '"' && !inSingleQuote) {
                inDoubleQuote = !inDoubleQuote;
            }
            if (c == ';' && !inSingleQuote && !inDoubleQuote) {
                if (!sb.toString().trim().isEmpty()) {
                    statements.add(sb.toString().trim());
                    sb.setLength(0);
                }
            } else {
                sb.append(c);
            }
        }
        if (!sb.toString().trim().isEmpty()) {
            statements.add(sb.toString().trim());
        }
        return statements;
    }

    private String cleanStatement(String stmt) {
        String[] lines = stmt.split("\n");
        StringBuilder sb = new StringBuilder();
        for (String line : lines) {
            String trimmed = line.trim();
            if (trimmed.startsWith("--") || trimmed.startsWith("#")) {
                continue;
            }
            sb.append(line).append("\n");
        }
        return sb.toString().trim();
    }
}
