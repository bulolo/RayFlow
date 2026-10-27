package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.config.properties.RayflowPaimonProperties;
import com.rayflow.server.model.entity.PaimonCatalog;
import com.rayflow.server.model.response.resource.PaimonDatabaseResponse;
import com.rayflow.server.model.response.resource.PaimonSnapshotLineageResponse;
import com.rayflow.server.model.response.resource.PaimonTableFileContentResponse;
import com.rayflow.server.model.response.resource.PaimonTableDefinitionResponse;
import com.rayflow.server.model.response.resource.PaimonTableFilesResponse;
import com.rayflow.server.model.response.resource.PaimonTablePreviewResponse;
import com.rayflow.server.model.response.resource.PaimonTableResponse;
import com.rayflow.server.model.response.resource.PaimonTableSchemaResponse;
import com.rayflow.server.model.response.resource.PaimonTableSnapshotsResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.hadoop.conf.Configuration;
import org.apache.paimon.PagedList;
import org.apache.paimon.Snapshot;
import org.apache.paimon.catalog.Catalog;
import org.apache.paimon.catalog.CatalogContext;
import org.apache.paimon.catalog.CatalogFactory;
import org.apache.paimon.catalog.Identifier;
import org.apache.paimon.options.Options;
import org.apache.paimon.schema.TableSchema;
import org.apache.paimon.table.FileStoreTable;
import org.apache.paimon.table.Table;
import org.apache.paimon.types.DataField;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.ConcurrentHashMap;

@Slf4j
@Service
@RequiredArgsConstructor
public class PaimonCatalogBrowserService {

    private final PaimonCatalogService paimonCatalogService;
    private final PaimonCatalogPreviewService paimonCatalogPreviewService;
    private final PaimonTableFileBrowserService paimonTableFileBrowserService;
    private final PaimonTableManifestReaderService paimonTableManifestReaderService;
    private final Map<String, CacheEntry<?>> cache = new ConcurrentHashMap<>();
    private final RayflowPaimonProperties paimonProperties;

    public List<PaimonDatabaseResponse> listDatabases(Long catalogId, boolean refresh) {
        String cacheKey = "databases:" + catalogId;
        return cached(cacheKey, refresh, () -> {
            try (Catalog catalog = createPaimonCatalog(catalogId)) {
                return catalog.listDatabases().stream()
                    .filter(value -> value != null && !value.isBlank())
                    .map(PaimonDatabaseResponse::new)
                    .toList();
            } catch (Exception e) {
                throw paimonApiException("读取 Paimon Database 列表失败", e);
            }
        });
    }

    public List<PaimonTableResponse> listTables(Long catalogId, String databaseName, boolean refresh) {
        String normalizedDatabase = requireIdentifier(databaseName, "databaseName");
        String cacheKey = "tables:" + catalogId + ":" + normalizedDatabase;
        return cached(cacheKey, refresh, () -> {
            try (Catalog catalog = createPaimonCatalog(catalogId)) {
                return catalog.listTables(normalizedDatabase).stream()
                    .filter(value -> value != null && !value.isBlank())
                    .map(table -> new PaimonTableResponse(normalizedDatabase, table))
                    .toList();
            } catch (Exception e) {
                throw paimonApiException("读取 Paimon Table 列表失败", e);
            }
        });
    }

    public void deleteDatabase(Long catalogId, String databaseName) {
        String normalizedDatabase = requireIdentifier(databaseName, "databaseName");
        try (Catalog catalog = createPaimonCatalog(catalogId)) {
            catalog.dropDatabase(normalizedDatabase, false, false);
            invalidateCatalogCache(catalogId);
        } catch (Exception e) {
            throw paimonApiException("删除 Paimon Database 失败（仅支持删除空 Database）", e);
        }
    }

    public void deleteTable(Long catalogId, String databaseName, String tableName) {
        String normalizedDatabase = requireIdentifier(databaseName, "databaseName");
        String normalizedTable = requireIdentifier(tableName, "tableName");
        try (Catalog catalog = createPaimonCatalog(catalogId)) {
            catalog.dropTable(Identifier.create(normalizedDatabase, normalizedTable), false);
            invalidateCatalogCache(catalogId);
        } catch (Exception e) {
            throw paimonApiException("删除 Paimon Table 失败", e);
        }
    }

    public PaimonTableSchemaResponse getTableSchema(Long catalogId, String databaseName, String tableName, boolean refresh) {
        String normalizedDatabase = requireIdentifier(databaseName, "databaseName");
        String normalizedTable = requireIdentifier(tableName, "tableName");
        String cacheKey = "schema:" + catalogId + ":" + normalizedDatabase + ":" + normalizedTable;
        return cached(cacheKey, refresh, () -> {
            try (Catalog catalog = createPaimonCatalog(catalogId)) {
                Table table = catalog.getTable(Identifier.create(normalizedDatabase, normalizedTable));
                TableSchema schema = resolveTableSchema(table);
                return PaimonTableSchemaResponse.builder()
                        .databaseName(normalizedDatabase)
                        .tableName(normalizedTable)
                        .columns(schema.fields().stream()
                                .map(field -> toSchemaColumn(field, schema))
                                .toList())
                        .build();
            } catch (Exception e) {
                throw paimonApiException("读取 Paimon Table Schema 失败", e);
            }
        });
    }

    public PaimonTableDefinitionResponse getTableDefinition(Long catalogId, String databaseName, String tableName, boolean refresh) {
        String normalizedDatabase = requireIdentifier(databaseName, "databaseName");
        String normalizedTable = requireIdentifier(tableName, "tableName");
        String cacheKey = "definition:" + catalogId + ":" + normalizedDatabase + ":" + normalizedTable;
        return cached(cacheKey, refresh, () -> {
            try (Catalog catalog = createPaimonCatalog(catalogId)) {
                Table table = catalog.getTable(Identifier.create(normalizedDatabase, normalizedTable));
                TableSchema schema = resolveTableSchema(table);
                Map<String, String> options = new TreeMap<>(schema.options());
                if (!options.containsKey("bucket")) {
                    options.put("bucket", String.valueOf(schema.numBuckets()));
                }
                return PaimonTableDefinitionResponse.builder()
                        .databaseName(normalizedDatabase)
                        .tableName(normalizedTable)
                        .qualifiedName(tableIdentifier(normalizedDatabase, normalizedTable))
                        .schemaId(schema.id())
                        .schemaVersion(schema.version())
                        .comment(schema.comment())
                        .partitionKeys(schema.partitionKeys())
                        .primaryKeys(schema.primaryKeys())
                        .bucketKeys(schema.bucketKeys())
                        .numBuckets(schema.numBuckets())
                        .options(options)
                        .createTableSql(buildCreateTableSql(normalizedDatabase, normalizedTable, schema, options))
                        .build();
            } catch (Exception e) {
                throw paimonApiException("读取 Paimon Table 定义失败", e);
            }
        });
    }

    public PaimonTableFilesResponse listTableFiles(
            Long catalogId, String databaseName, String tableName, String path, int page, int size, boolean refresh) {
        String cacheKey = "files:" + catalogId + ":" + databaseName + ":" + tableName + ":"
                + (path == null ? "" : path) + ":" + page + ":" + size;
        return cached(cacheKey, refresh,
                () -> paimonTableFileBrowserService.listTableFiles(catalogId, databaseName, tableName, path, page, size));
    }

    public PaimonTableFileContentResponse getTableFileContent(Long catalogId, String databaseName, String tableName, String path) {
        return paimonTableFileBrowserService.getTableFileContent(catalogId, databaseName, tableName, path);
    }

    public PaimonTableSnapshotsResponse listTableSnapshots(Long catalogId, String databaseName, String tableName) {
        String normalizedDatabase = requireIdentifier(databaseName, "databaseName");
        String normalizedTable = requireIdentifier(tableName, "tableName");
        try {
            Identifier identifier = Identifier.create(normalizedDatabase, normalizedTable);
            List<Snapshot> snapshots;
            try (Catalog catalog = createPaimonCatalog(catalogId)) {
                Table table = catalog.getTable(identifier);
                snapshots = readTableSnapshots(catalog, identifier, table);
            }
            List<String> columns = List.of(
                    "snapshot_id",
                    "schema_id",
                    "base_manifest_list",
                    "delta_manifest_list",
                    "changelog_manifest_list",
                    "index_manifest",
                    "commit_user",
                    "commit_identifier",
                    "commit_kind",
                    "commit_time",
                    "total_record_count",
                    "delta_record_count",
                    "changelog_record_count",
                    "watermark",
                    "next_row_id"
            );
            List<Map<String, Object>> rows = snapshots.stream()
                    .sorted(Comparator.comparingLong(Snapshot::id).reversed())
                    .limit(50)
                    .map(this::toSnapshotRow)
                    .toList();
            return PaimonTableSnapshotsResponse.builder()
                    .databaseName(normalizedDatabase)
                    .tableName(normalizedTable)
                    .columns(columns)
                    .rows(rows)
                    .message(rows.isEmpty() ? "暂无快照" : "ok")
                    .build();
        } catch (Exception e) {
            log.warn("Failed to read Paimon snapshots: catalogId={}, table={}.{}, errorType={}, error={}",
                    catalogId, normalizedDatabase, normalizedTable, e.getClass().getName(), e.getMessage(), e);
            return PaimonTableSnapshotsResponse.builder()
                    .databaseName(normalizedDatabase)
                    .tableName(normalizedTable)
                    .columns(List.of())
                    .rows(List.of())
                    .message("当前 Paimon/Flink 运行时暂不支持通过系统表读取快照，或该表暂无快照。")
                    .build();
        }
    }

    public PaimonSnapshotLineageResponse getSnapshotLineage(
            Long catalogId, String databaseName, String tableName, Long snapshotId) {
        String normalizedDatabase = requireIdentifier(databaseName, "databaseName");
        String normalizedTable = requireIdentifier(tableName, "tableName");
        if (snapshotId == null || snapshotId <= 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "snapshotId 必须大于 0");
        }
        try {
            return paimonTableManifestReaderService.readSnapshotLineage(
                    catalogId, normalizedDatabase, normalizedTable, snapshotId);
        } catch (Exception e) {
            throw paimonApiException("读取 Paimon 快照链路失败", e);
        }
    }

    private Catalog createPaimonCatalog(Long catalogId) {
        PaimonCatalog catalog = paimonCatalogService.getRequiredRuntimeCatalog(catalogId);
        Options options = new Options();
        paimonCatalogService.readRuntimeOptions(catalog).forEach(options::set);
        options.set("warehouse", catalog.getWarehouse());
        if (catalog.getMetastoreType() != null && !catalog.getMetastoreType().isBlank()) {
            options.set("metastore", catalog.getMetastoreType().trim());
        }
        return CatalogFactory.createCatalog(CatalogContext.create(options, new Configuration(false)));
    }

    private List<Snapshot> readTableSnapshots(Catalog catalog, Identifier identifier, Table table) throws Exception {
        if (table instanceof FileStoreTable fileStoreTable) {
            return fileStoreTable.store().snapshotManager().safelyGetAllSnapshots();
        }
        PagedList<Snapshot> snapshotPage = catalog.listSnapshotsPaged(identifier, 50, null);
        if (snapshotPage == null || snapshotPage.getElements() == null) {
            return List.of();
        }
        return snapshotPage.getElements();
    }

    private TableSchema resolveTableSchema(Table table) {
        if (table instanceof FileStoreTable fileStoreTable) {
            return fileStoreTable.schema();
        }
        throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "当前 Paimon 表类型暂不支持读取 Schema");
    }

    private PaimonTableSchemaResponse.Column toSchemaColumn(DataField field, TableSchema schema) {
        String name = field.name();
        return PaimonTableSchemaResponse.Column.builder()
                .name(name)
                .type(field.type().asSQLString())
                .nullable(String.valueOf(field.type().isNullable()))
                .key(schema.primaryKeys().contains(name) ? "PRI" : "")
                .defaultValue(field.defaultValue())
                .comment(field.description())
                .build();
    }

    private String buildCreateTableSql(String databaseName, String tableName, TableSchema schema, Map<String, String> options) {
        StringBuilder sql = new StringBuilder("CREATE TABLE ");
        sql.append(tableIdentifier(databaseName, tableName)).append(" (\n");
        List<String> definitions = new ArrayList<>();
        for (DataField field : schema.fields()) {
            StringBuilder column = new StringBuilder("  ");
            column.append(quoteIdentifier(field.name())).append(" ").append(field.type().asSQLString());
            if (field.defaultValue() != null && !field.defaultValue().isBlank()) {
                column.append(" DEFAULT ").append(field.defaultValue());
            }
            if (field.description() != null && !field.description().isBlank()) {
                column.append(" COMMENT '").append(escapeSqlLiteral(field.description())).append("'");
            }
            definitions.add(column.toString());
        }
        if (!schema.primaryKeys().isEmpty()) {
            definitions.add("  PRIMARY KEY (" + joinIdentifiers(schema.primaryKeys()) + ") NOT ENFORCED");
        }
        sql.append(String.join(",\n", definitions)).append("\n)");
        if (schema.comment() != null && !schema.comment().isBlank()) {
            sql.append("\nCOMMENT '").append(escapeSqlLiteral(schema.comment())).append("'");
        }
        if (!schema.partitionKeys().isEmpty()) {
            sql.append("\nPARTITIONED BY (").append(joinIdentifiers(schema.partitionKeys())).append(")");
        }
        if (!options.isEmpty()) {
            sql.append("\nWITH (\n");
            int index = 0;
            for (Map.Entry<String, String> entry : options.entrySet()) {
                sql.append("  '").append(escapeSqlLiteral(entry.getKey())).append("' = '")
                        .append(escapeSqlLiteral(entry.getValue())).append("'");
                if (++index < options.size()) {
                    sql.append(",");
                }
                sql.append("\n");
            }
            sql.append(")");
        }
        sql.append(";");
        return sql.toString();
    }

    private String joinIdentifiers(List<String> identifiers) {
        return String.join(", ", identifiers.stream().map(this::quoteIdentifier).toList());
    }

    private Map<String, Object> toSnapshotRow(Snapshot snapshot) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("snapshot_id", snapshot.id());
        row.put("schema_id", snapshot.schemaId());
        row.put("base_manifest_list", snapshot.baseManifestList());
        row.put("delta_manifest_list", snapshot.deltaManifestList());
        row.put("changelog_manifest_list", snapshot.changelogManifestList());
        row.put("index_manifest", snapshot.indexManifest());
        row.put("commit_user", snapshot.commitUser());
        row.put("commit_identifier", snapshot.commitIdentifier());
        row.put("commit_kind", snapshot.commitKind() == null ? null : snapshot.commitKind().name());
        row.put("commit_time", snapshot.timeMillis());
        row.put("total_record_count", snapshot.totalRecordCount());
        row.put("delta_record_count", snapshot.deltaRecordCount());
        row.put("changelog_record_count", snapshot.changelogRecordCount());
        row.put("watermark", normalizeWatermark(snapshot.watermark()));
        row.put("next_row_id", snapshot.nextRowId());
        return row;
    }

    private Long normalizeWatermark(Long watermark) {
        return watermark == null || watermark <= 0 ? null : watermark;
    }

    private BusinessException paimonApiException(String message, Exception e) {
        if (e instanceof BusinessException businessException) {
            return businessException;
        }
        return new BusinessException(ResultCode.BAD_REQUEST.getCode(), message + ": " + e.getMessage());
    }

    public PaimonTablePreviewResponse previewTable(Long catalogId, String databaseName, String tableName, Integer limit) {
        return paimonCatalogPreviewService.previewTable(catalogId, databaseName, tableName, limit);
    }

    public PaimonTablePreviewResponse queryTable(Long catalogId, String databaseName, String tableName, String sql, Integer limit) {
        return paimonCatalogPreviewService.queryTable(catalogId, databaseName, tableName, sql, limit);
    }

    @SuppressWarnings("unchecked")
    private <T> T cached(String key, boolean refresh, CacheSupplier<T> supplier) {
        CacheEntry<?> existing = cache.get(key);
        long now = System.currentTimeMillis();
        if (!refresh && existing != null && existing.expiresAt() > now) {
            return (T) existing.value();
        }
        T value = supplier.get();
        if (isEmptyCacheValue(value)) {
            cache.remove(key);
            return value;
        }
        cache.put(key, new CacheEntry<>(value, now + Math.max(paimonProperties.browser().cacheTtlMs(), 1000)));
        return value;
    }

    private boolean isEmptyCacheValue(Object value) {
        return value instanceof java.util.Collection<?> collection && collection.isEmpty();
    }

    private void invalidateCatalogCache(Long catalogId) {
        String catalogMarker = ":" + catalogId;
        cache.keySet().removeIf(key -> key.endsWith(catalogMarker) || key.contains(catalogMarker + ":"));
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

    private interface CacheSupplier<T> {
        T get();
    }

    private record CacheEntry<T>(T value, long expiresAt) {}
}
