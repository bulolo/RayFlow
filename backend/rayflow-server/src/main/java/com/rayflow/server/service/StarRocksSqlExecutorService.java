package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.StarRocksConnection;
import com.rayflow.server.model.response.resource.StarRocksPreviewResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.Statement;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

@Slf4j
@Service
@RequiredArgsConstructor
public class StarRocksSqlExecutorService {

    private static final int DEFAULT_QUERY_LIMIT = 1000;
    private static final int MAX_QUERY_LIMIT = 5000;

    private final StarRocksConnectionService connectionService;

    public void executeDdl(Long connectionId, StarRocksConnection connection, String rawSql) {
        String sql = normalizeDdl(rawSql);
        try (Connection jdbcConnection = connectionService.openJdbcConnection(connection);
             Statement statement = jdbcConnection.createStatement()) {
            statement.execute(sql);
        } catch (Exception e) {
            log.warn("Failed to execute StarRocks DDL on connection {}", connectionId, e);
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "StarRocks DDL 执行失败：" + e.getMessage());
        }
    }

    public SqlExecutionResult executeQuery(Long connectionId, StarRocksConnection connection, Integer limit, String rawSql) {
        int targetLimit = Math.min(Math.max(limit == null ? DEFAULT_QUERY_LIMIT : limit, 1), MAX_QUERY_LIMIT);
        String sql = normalizeSqlCommand(rawSql, targetLimit);
        List<StarRocksPreviewResponse.Column> columns = new java.util.ArrayList<>();
        List<Map<String, Object>> rows = new java.util.ArrayList<>();
        String message;
        boolean mutating = false;
        try (Connection jdbcConnection = connectionService.openJdbcConnection(connection);
             Statement statement = jdbcConnection.createStatement()) {
            statement.setMaxRows(targetLimit + 1);
            boolean hasResultSet = statement.execute(sql);
            if (!hasResultSet) {
                int updateCount = statement.getUpdateCount();
                mutating = true;
                StarRocksPreviewResponse response = StarRocksPreviewResponse.builder()
                        .databaseName(connectionService.normalizeDatabase(connection))
                        .objectName("SQL")
                        .columns(List.of())
                        .data(List.of())
                        .truncated(false)
                        .message(updateCount >= 0 ? "SQL 执行完成，影响行数：" + updateCount : "SQL 执行完成")
                        .build();
                return new SqlExecutionResult(response, mutating);
            }
            try (ResultSet resultSet = statement.getResultSet()) {
                ResultSetMetaData metaData = resultSet.getMetaData();
                for (int index = 1; index <= metaData.getColumnCount(); index++) {
                    columns.add(new StarRocksPreviewResponse.Column(metaData.getColumnLabel(index), metaData.getColumnTypeName(index)));
                }
                while (resultSet.next() && rows.size() < targetLimit) {
                    Map<String, Object> row = new LinkedHashMap<>();
                    for (int index = 1; index <= metaData.getColumnCount(); index++) {
                        row.put(metaData.getColumnLabel(index), resultSet.getObject(index));
                    }
                    rows.add(row);
                }
            }
            message = "查询完成，返回 " + rows.size() + " 行";
        } catch (Exception e) {
            log.warn("Failed to execute StarRocks SQL command on connection {}", connectionId, e);
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "StarRocks SQL 命令执行失败：" + e.getMessage());
        }
        StarRocksPreviewResponse response = StarRocksPreviewResponse.builder()
                .databaseName(connectionService.normalizeDatabase(connection))
                .objectName("SQL")
                .columns(columns)
                .data(rows)
                .truncated(rows.size() >= targetLimit)
                .message(message)
                .build();
        return new SqlExecutionResult(response, mutating);
    }

    private String normalizeDdl(String rawSql) {
        String sql = rawSql == null ? "" : rawSql.trim();
        if (sql.isBlank()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "SQL 不能为空");
        }
        if (sql.endsWith(";")) {
            sql = sql.substring(0, sql.length() - 1).trim();
        }
        if (sql.contains(";")) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "只允许执行单条 DDL");
        }
        String normalized = sql.replaceAll("\\s+", " ").toUpperCase(Locale.ROOT);
        if (!normalized.startsWith("CREATE TABLE ") && !normalized.startsWith("CREATE MATERIALIZED VIEW ")) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "仅支持 CREATE TABLE 或 CREATE MATERIALIZED VIEW");
        }
        return sql;
    }

    private String normalizeSqlCommand(String rawSql, int limit) {
        String sql = rawSql == null ? "" : rawSql.trim();
        if (sql.isBlank()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "SQL 不能为空");
        }
        if (sql.endsWith(";")) {
            sql = sql.substring(0, sql.length() - 1).trim();
        }
        if (sql.contains(";")) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "只允许执行单条 SQL");
        }
        String normalized = sql.replaceAll("\\s+", " ").toUpperCase(Locale.ROOT);
        boolean selectLike = normalized.startsWith("SELECT ") || normalized.startsWith("WITH ");
        if (selectLike && !normalized.matches("(?s).*\\sLIMIT\\s+\\d+\\s*$")) {
            return sql + " LIMIT " + limit;
        }
        return sql;
    }

    public record SqlExecutionResult(StarRocksPreviewResponse response, boolean mutating) {}
}
