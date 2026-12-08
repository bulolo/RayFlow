package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.StarRocksConnection;
import com.rayflow.server.model.enums.DataSourceEngine;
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
public class DatabaseSqlExecutionService {

    private static final int MAX_LOGGED_ROWS = 20;
    private static final int MAX_LOGGED_CELL_LENGTH = 512;

    private static final int DEFAULT_QUERY_TIMEOUT_MINUTES = 5;
    private final StarRocksConnectionService starRocksConnectionService;
    private final DataSourceConnectionService dataSourceConnectionService;
    private final ConcurrentMap<String, Statement> runningStatements = new ConcurrentHashMap<>();
    private final Set<String> cancellationRequests = ConcurrentHashMap.newKeySet();

    public QuerySummary executeJob(String executionKey, Long tenantId, Job job, String sql, String statementType, int timeoutMinutes) {
        return job.getDataSourceConnectionId() == null
                ? executeStarRocks(executionKey, job.getStarrocksConnectionId(), tenantId, sql, statementType, timeoutMinutes)
                : executeDataSource(executionKey, job.getDataSourceConnectionId(), tenantId, sql, statementType, timeoutMinutes);
    }

    QuerySummary executeStarRocks(String executionKey, Long connectionId, Long tenantId, String rawSql, String statementType, int timeoutMinutes) {
        StarRocksConnection connection = starRocksConnectionService.getRequiredForTenant(connectionId, tenantId);
        String sql = StarRocksJobSqlValidator.validate(rawSql, statementType);
        return executeJdbc(executionKey, connectionId, tenantId, sql, statementType, timeoutMinutes, false,
                timeout -> starRocksConnectionService.openJdbcConnection(connection, timeout));
    }

    QuerySummary executeDataSource(String executionKey, Long connectionId, Long tenantId, String rawSql,
                                          String statementType, int timeoutMinutes) {
        var source = dataSourceConnectionService.requireDatabaseSqlSourceForExecution(connectionId, tenantId);
        String sql = DatabaseReadOnlySqlValidator.validate(rawSql, statementType, source.getEngine());
        int queryTimeout = timeoutMinutes > 0 ? timeoutMinutes : DEFAULT_QUERY_TIMEOUT_MINUTES;
        return executeJdbc(executionKey, connectionId, tenantId, sql, "QUERY", queryTimeout, true, timeout -> {
            Connection connection = dataSourceConnectionService.openDatabaseSqlConnection(source, timeout);
            try {
                if (source.getEngine() == DataSourceEngine.POSTGRESQL || source.getEngine() == DataSourceEngine.MYSQL) {
                    connection.setReadOnly(true);
                }
                if (source.getEngine() != DataSourceEngine.DORIS) {
                    connection.setAutoCommit(false);
                }
                if (source.getEngine() == DataSourceEngine.POSTGRESQL && source.getNamespaceName() != null) {
                    connection.setSchema(source.getNamespaceName());
                }
                return connection;
            } catch (Exception failure) {
                try {
                    connection.close();
                } catch (Exception suppressed) {
                    failure.addSuppressed(suppressed);
                }
                throw failure;
            }
        });
    }

    private QuerySummary executeJdbc(String executionKey, Long connectionId, Long tenantId, String sql,
                                     String statementType, int timeoutMinutes, boolean nativeSource, JdbcConnection opener) {
        int timeoutSeconds = timeoutMinutes <= 0 ? 0 : (int) Math.min((long) timeoutMinutes * 60, Integer.MAX_VALUE);
        int socketTimeoutMillis = timeoutSeconds <= 0
                ? 0
                : (int) Math.min((long) timeoutSeconds * 1_000 + 5_000, Integer.MAX_VALUE);
        try (Connection jdbcConnection = opener.open(socketTimeoutMillis);
            Statement statement = jdbcConnection.createStatement()) {
            if (executionKey != null) {
                synchronized (runningStatements) {
                    runningStatements.put(executionKey, statement);
                    if (cancellationRequests.remove(executionKey)) {
                        throw new IllegalStateException("SQL 已取消");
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
            } finally {
                if (nativeSource && !jdbcConnection.getAutoCommit()) {
                    jdbcConnection.rollback();
                }
            }
        } catch (Exception e) {
            if (nativeSource) {
                var failure = DataSourceInspector.failed(e);
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), failure.message());
            }
            log.warn("StarRocks JDBC execution failed: connectionId={}, tenantId={}", connectionId, tenantId, e);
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
            log.warn("Failed to cancel DB SQL execution: executionKey={}", executionKey, e);
        }
    }

    private String truncate(String value) {
        return value.length() <= MAX_LOGGED_CELL_LENGTH
                ? value
                : value.substring(0, MAX_LOGGED_CELL_LENGTH) + "…";
    }

    @FunctionalInterface
    private interface JdbcConnection {
        Connection open(int socketTimeoutMillis) throws Exception;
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
