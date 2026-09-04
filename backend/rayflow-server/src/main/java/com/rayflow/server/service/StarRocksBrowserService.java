package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.config.properties.RayflowStarRocksProperties;
import com.rayflow.server.model.entity.StarRocksConnection;
import com.rayflow.server.model.request.resource.StarRocksDdlRequest;
import com.rayflow.server.model.request.resource.StarRocksSqlQueryRequest;
import com.rayflow.server.model.response.resource.StarRocksCatalogResponse;
import com.rayflow.server.model.response.resource.StarRocksDatabaseResponse;
import com.rayflow.server.model.response.resource.StarRocksObjectDefinitionResponse;
import com.rayflow.server.model.response.resource.StarRocksObjectResponse;
import com.rayflow.server.model.response.resource.StarRocksObjectSchemaResponse;
import com.rayflow.server.model.response.resource.StarRocksPreviewResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.sql.Connection;
import java.sql.DatabaseMetaData;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Supplier;

@Slf4j
@Service
@RequiredArgsConstructor
public class StarRocksBrowserService {

    private static final int MAX_PREVIEW_LIMIT = 500;

    private final StarRocksConnectionService connectionService;
    private final StarRocksSqlExecutorService sqlExecutorService;
    private final Map<String, CacheEntry<?>> cache = new ConcurrentHashMap<>();
    private final RayflowStarRocksProperties starRocksProperties;

    public List<StarRocksCatalogResponse> listCatalogs(Long connectionId, boolean refresh) {
        StarRocksConnection connection = connectionService.getRequired(connectionId);
        return cached("starrocks:" + connectionId + ":catalogs", refresh, () -> {
            List<StarRocksCatalogResponse> catalogs = new ArrayList<>();
            executeQuery(connection, "SHOW CATALOGS", resultSet -> {
                ResultSetMetaData metaData = resultSet.getMetaData();
                while (resultSet.next()) {
                    String catalog = findColumnValue(resultSet, metaData, "Catalog", "catalog");
                    if (catalog == null) {
                        catalog = firstColumnValue(resultSet, metaData);
                    }
                    if (catalog != null && !catalog.isBlank()) {
                        catalogs.add(new StarRocksCatalogResponse(
                                catalog,
                                findColumnValue(resultSet, metaData, "Type", "type"),
                                findColumnValue(resultSet, metaData, "Comment", "comment")
                        ));
                    }
                }
            });
            return catalogs;
        });
    }

    public List<StarRocksDatabaseResponse> listDatabases(Long connectionId, String catalogName, boolean refresh) {
        StarRocksConnection connection = connectionService.getRequired(connectionId);
        String catalog = requireCatalog(catalogName);
        return cached("starrocks:" + connectionId + ":databases:" + catalog, refresh, () -> {
            List<StarRocksDatabaseResponse> databases = new ArrayList<>();
            executeQuery(connection, "SHOW DATABASES FROM " + quoteIdentifier(catalog), resultSet -> {
                while (resultSet.next()) {
                    String database = resultSet.getString(1);
                    if (!isSystemDatabase(database)) {
                        databases.add(new StarRocksDatabaseResponse(catalog, database));
                    }
                }
            });
            return databases;
        });
    }

    public List<StarRocksObjectResponse> listObjects(Long connectionId, String catalogName, String databaseName, boolean refresh) {
        StarRocksConnection connection = connectionService.getRequired(connectionId);
        String catalog = requireCatalog(catalogName);
        String database = requireIdentifier(databaseName, "Database");
        return cached("starrocks:" + connectionId + ":objects:" + catalog + "." + database, refresh, () -> {
            Set<String> materializedViews = collectMaterializedViews(connection, catalog, database);
            List<StarRocksObjectResponse> objects = new ArrayList<>();
            executeQuery(connection, "SHOW FULL TABLES FROM " + qualifiedName(catalog, database), resultSet -> {
                while (resultSet.next()) {
                    String objectName = resultSet.getString(1);
                    String rawType = resultSet.getString(2);
                    String objectType = materializedViews.contains(objectName) ? "MATERIALIZED_VIEW" : normalizeObjectType(rawType);
                    objects.add(new StarRocksObjectResponse(catalog, database, objectName, objectType));
                }
            });
            return objects;
        });
    }

    public StarRocksObjectSchemaResponse getSchema(Long connectionId, String catalogName, String databaseName, String objectName, boolean refresh) {
        StarRocksConnection connection = connectionService.getRequired(connectionId);
        String catalog = requireCatalog(catalogName);
        String database = requireIdentifier(databaseName, "Database");
        String object = requireIdentifier(objectName, "对象");
        return cached("starrocks:" + connectionId + ":schema:" + catalog + "." + database + "." + object, refresh, () -> {
            List<StarRocksObjectSchemaResponse.Column> columns = new ArrayList<>();
            executeQuery(connection, "SHOW FULL COLUMNS FROM " + qualifiedName(catalog, database, object), resultSet -> {
                ResultSetMetaData metaData = resultSet.getMetaData();
                while (resultSet.next()) {
                    columns.add(new StarRocksObjectSchemaResponse.Column(
                            findColumnValue(resultSet, metaData, "Field", "field", "Column", "column"),
                            findColumnValue(resultSet, metaData, "Type", "type"),
                            findColumnValue(resultSet, metaData, "Null", "nullable"),
                            findColumnValue(resultSet, metaData, "Key", "key"),
                            findColumnValue(resultSet, metaData, "Default", "default"),
                            findColumnValue(resultSet, metaData, "Extra", "extra"),
                            findColumnValue(resultSet, metaData, "Comment", "comment")
                    ));
                }
            });
            return StarRocksObjectSchemaResponse.builder()
                    .catalogName(catalog)
                    .databaseName(database)
                    .objectName(object)
                    .columns(columns)
                    .build();
        });
    }

    public StarRocksObjectDefinitionResponse getDefinition(Long connectionId, String catalogName, String databaseName, String objectName, boolean refresh) {
        StarRocksConnection connection = connectionService.getRequired(connectionId);
        String catalog = requireCatalog(catalogName);
        String database = requireIdentifier(databaseName, "Database");
        String object = requireIdentifier(objectName, "对象");
        return cached("starrocks:" + connectionId + ":definition:" + catalog + "." + database + "." + object, refresh, () -> {
            List<StarRocksObjectResponse> objects = listObjects(connectionId, catalog, database, refresh);
            String objectType = objects.stream()
                    .filter(item -> object.equals(item.getObjectName()))
                    .map(StarRocksObjectResponse::getObjectType)
                    .findFirst()
                    .orElse("TABLE");
            String statement = "MATERIALIZED_VIEW".equals(objectType)
                    ? "SHOW CREATE MATERIALIZED VIEW " + qualifiedName(catalog, database, object)
                    : "SHOW CREATE TABLE " + qualifiedName(catalog, database, object);
            StringBuilder createSql = new StringBuilder();
            executeQuery(connection, statement, resultSet -> {
                if (resultSet.next()) {
                    ResultSetMetaData metaData = resultSet.getMetaData();
                    createSql.append(resultSet.getString(metaData.getColumnCount()));
                }
            });
            if (createSql.toString().trim().toUpperCase(Locale.ROOT).startsWith("CREATE MATERIALIZED VIEW")) {
                objectType = "MATERIALIZED_VIEW";
            }
            return StarRocksObjectDefinitionResponse.builder()
                    .catalogName(catalog)
                    .databaseName(database)
                    .objectName(object)
                    .objectType(objectType)
                    .createSql(createSql.toString())
                    .build();
        });
    }

    public StarRocksPreviewResponse listPartitions(Long connectionId, String catalogName, String databaseName, String objectName, boolean refresh) {
        StarRocksConnection connection = connectionService.getRequired(connectionId);
        String catalog = requireCatalog(catalogName);
        String database = requireIdentifier(databaseName, "Database");
        String object = requireIdentifier(objectName, "对象");
        return cached("starrocks:" + connectionId + ":partitions:" + catalog + "." + database + "." + object, refresh, () -> {
            List<StarRocksPreviewResponse.Column> columns = new ArrayList<>();
            List<Map<String, Object>> rows = new ArrayList<>();
            boolean usedFallback = false;
            try {
                readPartitionRows(connection, "SHOW PARTITIONS FROM " + qualifiedName(catalog, database, object), columns, rows);
            } catch (BusinessException e) {
                if (!isShowPartitionsNullConversionFailure(e)) {
                    throw e;
                }
                usedFallback = true;
                columns.clear();
                rows.clear();
                String fallbackSql = buildPartitionsMetaSql(catalog, database, object);
                log.info("SHOW PARTITIONS hit StarRocks null conversion bug, falling back to partitions_meta for {}.{}.{}",
                        catalog, database, object);
                readPartitionRows(connection, fallbackSql, columns, rows);
            }
            return StarRocksPreviewResponse.builder()
                    .catalogName(catalog)
                    .databaseName(database)
                    .objectName(object)
                    .columns(columns)
                    .data(rows)
                    .truncated(false)
                    .message("分区读取完成，返回 " + rows.size() + " 行" + (usedFallback ? "（已使用兼容模式）" : ""))
                    .build();
        });
    }

    private void readPartitionRows(StarRocksConnection connection, String sql,
                                   List<StarRocksPreviewResponse.Column> columns,
                                   List<Map<String, Object>> rows) {
        executeQuery(connection, sql, resultSet -> {
            ResultSetMetaData metaData = resultSet.getMetaData();
            for (int index = 1; index <= metaData.getColumnCount(); index++) {
                columns.add(new StarRocksPreviewResponse.Column(metaData.getColumnLabel(index), metaData.getColumnTypeName(index)));
            }
            while (resultSet.next()) {
                Map<String, Object> row = new LinkedHashMap<>();
                for (int index = 1; index <= metaData.getColumnCount(); index++) {
                    row.put(metaData.getColumnLabel(index), resultSet.getObject(index));
                }
                rows.add(row);
            }
        });
    }

    static boolean isShowPartitionsNullConversionFailure(Throwable throwable) {
        Throwable current = throwable;
        while (current != null) {
            String message = current.getMessage();
            if (message != null
                    && message.contains("Object.toString()")
                    && message.contains("\"comparable\" is null")) {
                return true;
            }
            current = current.getCause();
        }
        return false;
    }

    static String buildPartitionsMetaSql(String catalog, String database, String object) {
        return "SELECT * FROM " + quoteStaticIdentifier(catalog) + ".`information_schema`.`partitions_meta`"
                + " WHERE DB_NAME = '" + escapeSqlLiteral(database) + "'"
                + " AND TABLE_NAME = '" + escapeSqlLiteral(object) + "'";
    }

    private static String quoteStaticIdentifier(String identifier) {
        return "`" + identifier.replace("`", "``") + "`";
    }

    private static String escapeSqlLiteral(String value) {
        return value.replace("\\", "\\\\").replace("'", "''");
    }

    public StarRocksPreviewResponse preview(Long connectionId, String catalogName, String databaseName, String objectName, Integer limit) {
        StarRocksConnection connection = connectionService.getRequired(connectionId);
        String catalog = requireCatalog(catalogName);
        String database = requireIdentifier(databaseName, "Database");
        String object = requireIdentifier(objectName, "对象");
        int targetLimit = Math.min(Math.max(limit == null ? 100 : limit, 1), MAX_PREVIEW_LIMIT);
        List<StarRocksPreviewResponse.Column> columns = new ArrayList<>();
        List<Map<String, Object>> rows = new ArrayList<>();
        String sql = "SELECT * FROM " + qualifiedName(catalog, database, object) + " LIMIT " + targetLimit;
        executeQuery(connection, sql, resultSet -> {
            ResultSetMetaData metaData = resultSet.getMetaData();
            for (int index = 1; index <= metaData.getColumnCount(); index++) {
                columns.add(new StarRocksPreviewResponse.Column(metaData.getColumnLabel(index), metaData.getColumnTypeName(index)));
            }
            while (resultSet.next()) {
                Map<String, Object> row = new LinkedHashMap<>();
                for (int index = 1; index <= metaData.getColumnCount(); index++) {
                    row.put(metaData.getColumnLabel(index), resultSet.getObject(index));
                }
                rows.add(row);
            }
        });
        return StarRocksPreviewResponse.builder()
                .catalogName(catalog)
                .databaseName(database)
                .objectName(object)
                .columns(columns)
                .data(rows)
                .truncated(rows.size() >= targetLimit)
                .build();
    }

    public void executeDdl(Long connectionId, StarRocksDdlRequest request) {
        StarRocksConnection connection = connectionService.getRequired(connectionId);
        sqlExecutorService.executeDdl(connectionId, connection, request.getSql());
        evictConnectionCache(connectionId);
    }

    public StarRocksPreviewResponse executeQuery(Long connectionId, StarRocksSqlQueryRequest request) {
        StarRocksConnection connection = connectionService.getRequired(connectionId);
        StarRocksSqlExecutorService.SqlExecutionResult result =
                sqlExecutorService.executeQuery(connectionId, connection, request.getLimit(), request.getSql());
        if (result.mutating()) {
            evictConnectionCache(connectionId);
        }
        return result.response();
    }

    private void executeQuery(StarRocksConnection connection, String sql, ResultSetConsumer consumer) {
        try (Connection jdbcConnection = connectionService.openJdbcConnection(connection);
             Statement statement = jdbcConnection.createStatement();
             ResultSet resultSet = statement.executeQuery(sql)) {
            consumer.accept(resultSet);
        } catch (Exception e) {
            log.warn("Failed to query StarRocks metadata: {}", sql, e);
            if (e instanceof BusinessException businessException) {
                throw businessException;
            }
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "StarRocks 浏览失败：" + rootMessage(e), e);
        }
    }

    private String rootMessage(Throwable throwable) {
        Throwable root = throwable;
        while (root.getCause() != null && root.getCause() != root) {
            root = root.getCause();
        }
        String message = root.getMessage();
        return message == null || message.isBlank() ? root.getClass().getSimpleName() : message;
    }

    @SuppressWarnings("unchecked")
    private <T> T cached(String key, boolean refresh, Supplier<T> supplier) {
        long now = System.currentTimeMillis();
        CacheEntry<?> current = cache.get(key);
        if (!refresh && current != null && current.expireAt > now) {
            return (T) current.value;
        }
        T value = supplier.get();
        cache.put(key, new CacheEntry<>(value, now + Math.max(starRocksProperties.browser().cacheTtlMs(), 1000)));
        return value;
    }

    private void evictConnectionCache(Long connectionId) {
        String prefix = "starrocks:" + connectionId + ":";
        cache.keySet().removeIf(key -> key.startsWith(prefix));
    }

    private Set<String> collectMaterializedViews(StarRocksConnection connection, String catalog, String database) {
        Set<String> materializedViews = new HashSet<>();
        try (Connection jdbcConnection = connectionService.openJdbcConnection(connection);
             Statement statement = jdbcConnection.createStatement()) {
            statement.execute("USE " + qualifiedName(catalog, database));
            try (ResultSet resultSet = statement.executeQuery("SHOW MATERIALIZED VIEWS")) {
                ResultSetMetaData metaData = resultSet.getMetaData();
                while (resultSet.next()) {
                    String name = findColumnValue(resultSet, metaData, "name", "mv_name", "table_name", "Name");
                    if (name == null) {
                        name = firstColumnValue(resultSet, metaData);
                    }
                    if (name != null && !name.isBlank()) {
                        materializedViews.add(name);
                    }
                }
            }
        } catch (Exception e) {
            log.debug("Skip StarRocks materialized view type enrichment for database {}.{}: {}", catalog, database, e.getMessage());
        }
        return materializedViews;
    }

    private String findColumnValue(ResultSet resultSet, ResultSetMetaData metaData, String... candidates) throws Exception {
        for (String candidate : candidates) {
            for (int index = 1; index <= metaData.getColumnCount(); index++) {
                if (candidate.equalsIgnoreCase(metaData.getColumnLabel(index))) {
                    return resultSet.getString(index);
                }
            }
        }
        return null;
    }

    private String firstColumnValue(ResultSet resultSet, ResultSetMetaData metaData) throws Exception {
        return metaData.getColumnCount() > 0 ? resultSet.getString(1) : null;
    }

    private String requireIdentifier(String value, String label) {
        if (value == null || value.isBlank()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), label + " 不能为空");
        }
        String trimmed = value.trim();
        if (trimmed.length() > 128 || trimmed.contains("\u0000")) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), label + " 不合法");
        }
        return trimmed;
    }

    private String requireCatalog(String catalogName) {
        if (catalogName == null || catalogName.isBlank()) {
            return "default_catalog";
        }
        String catalog = requireIdentifier(catalogName, "Catalog");
        return catalog;
    }

    private String qualifiedName(String... identifiers) {
        return java.util.Arrays.stream(identifiers)
                .map(this::quoteIdentifier)
                .reduce((left, right) -> left + "." + right)
                .orElseThrow();
    }

    private String quoteIdentifier(String identifier) {
        return "`" + identifier.replace("`", "``") + "`";
    }

    private String normalizeObjectType(String rawType) {
        if (rawType == null) {
            return "TABLE";
        }
        String normalized = rawType.trim().toUpperCase(Locale.ROOT).replace(' ', '_');
        if (normalized.contains("MATERIALIZED") && normalized.contains("VIEW")) {
            return "MATERIALIZED_VIEW";
        }
        if (normalized.contains("VIEW")) {
            return "VIEW";
        }
        return "TABLE";
    }

    private boolean isSystemDatabase(String database) {
        if (database == null) {
            return true;
        }
        String normalized = database.toLowerCase(Locale.ROOT);
        return normalized.equals("information_schema")
                || normalized.equals("_statistics_")
                || normalized.equals("mysql")
                || normalized.equals("sys");
    }

    private record CacheEntry<T>(T value, long expireAt) {
    }

    @FunctionalInterface
    private interface ResultSetConsumer {
        void accept(ResultSet resultSet) throws Exception;
    }
}
