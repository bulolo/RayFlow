package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.StarRocksConnection;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.Set;

@Slf4j
@Service
@RequiredArgsConstructor
public class SchedulerStarRocksSqlService {

    private static final int MAX_LOGGED_ROWS = 20;
    private static final int MAX_LOGGED_CELL_LENGTH = 512;

    private final StarRocksConnectionService connectionService;
    private final ConcurrentMap<String, Statement> runningStatements = new ConcurrentHashMap<>();
    private final Set<String> cancellationRequests = ConcurrentHashMap.newKeySet();

    public QuerySummary execute(String executionKey, Long connectionId, Long tenantId, String rawSql, String statementType, int timeoutMinutes) {
        StarRocksConnection connection = connectionService.getRequiredForTenant(connectionId, tenantId);
        String sql = StarRocksSchedulerSql.validate(rawSql, statementType);
        int timeoutSeconds = timeoutMinutes <= 0 ? 0 : (int) Math.min((long) timeoutMinutes * 60, Integer.MAX_VALUE);
        int socketTimeoutMillis = timeoutSeconds <= 0
                ? 0
                : (int) Math.min((long) timeoutSeconds * 1_000 + 5_000, Integer.MAX_VALUE);
        try (Connection jdbcConnection = connectionService.openJdbcConnection(connection, socketTimeoutMillis);
            Statement statement = jdbcConnection.createStatement()) {
            if (executionKey != null) {
                synchronized (runningStatements) {
                    runningStatements.put(executionKey, statement);
                    if (cancellationRequests.remove(executionKey)) {
                        statement.cancel();
                    }
                }
            }
            if (timeoutSeconds > 0) {
                statement.setQueryTimeout(timeoutSeconds);
            }
            if ("COMMAND".equals(statementType)) {
                boolean hasResultSet = statement.execute(sql);
                if (hasResultSet) {
                    throw new IllegalStateException("写入语句返回了查询结果，请检查 SQL");
                }
                return new QuerySummary(0, List.of(), false, null, true, statement.getLargeUpdateCount());
            }
            try (ResultSet rows = statement.executeQuery(sql)) {
                ResultSetMetaData metadata = rows.getMetaData();
                List<String> samples = new ArrayList<>();
                Map<String, Object> firstRow = null;
                long count = 0;
                while (rows.next()) {
                    count++;
                    if (count == 1 || samples.size() < MAX_LOGGED_ROWS) {
                        List<String> values = new ArrayList<>();
                        Map<String, Object> currentRow = count == 1 ? new LinkedHashMap<>() : null;
                        for (int column = 1; column <= metadata.getColumnCount(); column++) {
                            Object value = rows.getObject(column);
                            String label = metadata.getColumnLabel(column);
                            if (currentRow != null) currentRow.put(label, value);
                            String text = value == null ? "NULL" : String.valueOf(value);
                            values.add(label + "=" + truncate(text));
                        }
                        if (count == 1) firstRow = currentRow;
                        if (samples.size() < MAX_LOGGED_ROWS) samples.add(String.join(", ", values));
                    }
                }
                return new QuerySummary(count, samples, count > MAX_LOGGED_ROWS, firstRow, false, -1);
            }
        } catch (Exception e) {
            log.warn("Scheduler StarRocks SQL execution failed: connectionId={}, tenantId={}", connectionId, tenantId, e);
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "StarRocks SQL 执行失败: " + e.getMessage());
        } finally {
            if (executionKey != null) {
                synchronized (runningStatements) {
                    runningStatements.remove(executionKey);
                    cancellationRequests.remove(executionKey);
                }
            }
        }
    }

    public void cancelExecution(String executionKey) {
        if (executionKey == null) {
            return;
        }
        try {
            synchronized (runningStatements) {
                Statement statement = runningStatements.get(executionKey);
                if (statement == null) {
                    cancellationRequests.add(executionKey);
                    return;
                }
                statement.cancel();
            }
        } catch (Exception e) {
            log.warn("Failed to cancel StarRocks SQL query: executionKey={}", executionKey, e);
        }
    }

    private String truncate(String value) {
        return value.length() <= MAX_LOGGED_CELL_LENGTH
                ? value
                : value.substring(0, MAX_LOGGED_CELL_LENGTH) + "…";
    }

    public record QuerySummary(
            long rowCount,
            List<String> sampleRows,
            boolean truncated,
            Map<String, Object> firstRow,
            boolean command,
            long affectedRows) {
    }
}
