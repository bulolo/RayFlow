package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.PaimonCatalog;
import com.rayflow.server.model.response.resource.PaimonSnapshotLineageResponse;
import com.rayflow.server.model.response.resource.PaimonTableFileContentResponse;
import lombok.RequiredArgsConstructor;
import org.apache.hadoop.conf.Configuration;
import org.apache.paimon.Snapshot;
import org.apache.paimon.catalog.Catalog;
import org.apache.paimon.catalog.CatalogContext;
import org.apache.paimon.catalog.CatalogFactory;
import org.apache.paimon.catalog.Identifier;
import org.apache.paimon.fs.FileStatus;
import org.apache.paimon.index.IndexFileMeta;
import org.apache.paimon.io.DataFileMeta;
import org.apache.paimon.manifest.IndexManifestEntry;
import org.apache.paimon.manifest.ManifestEntry;
import org.apache.paimon.manifest.ManifestFile;
import org.apache.paimon.manifest.ManifestFileMeta;
import org.apache.paimon.manifest.ManifestList;
import org.apache.paimon.options.Options;
import org.apache.paimon.table.FileStoreTable;
import org.apache.paimon.table.Table;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

@Service
@RequiredArgsConstructor
public class PaimonTableManifestReaderService {

    private static final int MAX_FILE_ENTRIES = 500;

    private final PaimonCatalogService paimonCatalogService;

    public boolean supports(String path) {
        return isManifestListPath(path) || isDataManifestPath(path) || isIndexManifestPath(path) || isIndexFilePath(path);
    }

    public PaimonTableFileContentResponse readContent(
            Long catalogId,
            String databaseName,
            String tableName,
            String path) throws Exception {
        if (isManifestListPath(path)) {
            return readManifestListContent(catalogId, databaseName, tableName, path);
        }
        if (isDataManifestPath(path)) {
            return readDataManifestContent(catalogId, databaseName, tableName, path);
        }
        if (isIndexManifestPath(path)) {
            return readIndexManifestContent(catalogId, databaseName, tableName, path);
        }
        if (isIndexFilePath(path)) {
            return readIndexFileContent(catalogId, databaseName, tableName, path);
        }
        throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "不支持解析当前 Paimon 文件: " + path);
    }

    public PaimonSnapshotLineageResponse readSnapshotLineage(
            Long catalogId,
            String databaseName,
            String tableName,
            Long snapshotId) throws Exception {
        try (Catalog catalog = createPaimonCatalog(catalogId)) {
            Table table = catalog.getTable(Identifier.create(databaseName, tableName));
            if (!(table instanceof FileStoreTable fileStoreTable)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "当前 Paimon 表类型暂不支持读取快照链路");
            }

            var snapshotManager = fileStoreTable.store().snapshotManager();
            if (!snapshotManager.snapshotExists(snapshotId)) {
                throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "未找到或已过期的 Paimon 快照: " + snapshotId);
            }
            Snapshot snapshot = snapshotManager.snapshot(snapshotId);
            var manifestList = fileStoreTable.store().manifestListFactory().create();
            var manifestFile = fileStoreTable.store().manifestFileFactory().create();
            List<PaimonSnapshotLineageResponse.ManifestListNode> manifestLists = new ArrayList<>();
            addManifestListNode(manifestLists, fileStoreTable, manifestList, manifestFile, "DELTA", "增量清单",
                    snapshot.deltaManifestList(), snapshot.deltaManifestListSize());
            addManifestListNode(manifestLists, fileStoreTable, manifestList, manifestFile, "CHANGELOG", "变更清单",
                    snapshot.changelogManifestList(), snapshot.changelogManifestListSize());
            int manifestCount = manifestLists.stream().mapToInt(PaimonSnapshotLineageResponse.ManifestListNode::getManifestCount).sum();
            int dataFileCount = manifestLists.stream().mapToInt(PaimonSnapshotLineageResponse.ManifestListNode::getDataFileCount).sum();
            return PaimonSnapshotLineageResponse.builder()
                    .databaseName(databaseName)
                    .tableName(tableName)
                    .snapshotId(snapshot.id())
                    .deltaRecordCount(snapshot.deltaRecordCount())
                    .changelogRecordCount(snapshot.changelogRecordCount())
                    .manifestCount(manifestCount)
                    .dataFileCount(dataFileCount)
                    .manifestLists(manifestLists)
                    .build();
        }
    }

    private void addManifestListNode(
            List<PaimonSnapshotLineageResponse.ManifestListNode> target,
            FileStoreTable fileStoreTable,
            ManifestList manifestList,
            ManifestFile manifestFile,
            String type,
            String label,
            String fileName,
            Long fileSize) throws Exception {
        if (fileName == null || fileName.isBlank()) {
            return;
        }
        List<PaimonSnapshotLineageResponse.ManifestNode> manifestNodes = new ArrayList<>();
        int dataFileCount = 0;
        for (ManifestFileMeta manifest : manifestList.read(fileName)) {
            List<PaimonSnapshotLineageResponse.DataFileNode> dataFiles = manifestFile.read(
                            manifest.fileName(), null, null, null, row -> true, entry -> true)
                    .stream()
                    .map(entry -> toDataFileNode(fileStoreTable, entry))
                    .toList();
            dataFileCount += dataFiles.size();
            manifestNodes.add(PaimonSnapshotLineageResponse.ManifestNode.builder()
                    .fileName(manifest.fileName())
                    .fileSize(manifest.fileSize())
                    .addedFiles(manifest.numAddedFiles())
                    .deletedFiles(manifest.numDeletedFiles())
                    .dataFiles(dataFiles)
                    .build());
        }
        target.add(PaimonSnapshotLineageResponse.ManifestListNode.builder()
                .type(type)
                .label(label)
                .fileName(fileName)
                .fileSize(fileSize)
                .manifestCount(manifestNodes.size())
                .dataFileCount(dataFileCount)
                .manifests(manifestNodes)
                .build());
    }

    private PaimonTableFileContentResponse readManifestListContent(
            Long catalogId,
            String databaseName,
            String tableName,
            String path) throws Exception {
        String tablePath = resolveTablePath(catalogId, databaseName, tableName);
        try (Catalog catalog = createPaimonCatalog(catalogId)) {
            Table table = catalog.getTable(Identifier.create(databaseName, tableName));
            if (!(table instanceof FileStoreTable fileStoreTable)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "当前 Paimon 表类型暂不支持解析 manifest-list");
            }
            String manifestListName = fileName(path);
            var manifestList = fileStoreTable.store().manifestListFactory().create();
            List<ManifestFileMeta> manifests = manifestList.read(manifestListName);
            List<Map<String, Object>> rows = manifests.stream()
                    .limit(MAX_FILE_ENTRIES)
                    .map(this::toManifestFileMetaRow)
                    .toList();
            return PaimonTableFileContentResponse.builder()
                    .databaseName(databaseName)
                    .tableName(tableName)
                    .tablePath(tablePath)
                    .path(path)
                    .name(manifestListName)
                    .contentType("application/x-paimon-manifest-list")
                    .size(manifestList.fileSize(manifestListName))
                    .truncated(manifests.size() > MAX_FILE_ENTRIES)
                    .viewable(true)
                    .columns(List.of(
                            "file_name", "file_size", "added_files", "deleted_files", "schema_id",
                            "min_bucket", "max_bucket", "min_level", "max_level", "min_row_id", "max_row_id"))
                    .rows(rows)
                    .message("ok")
                    .build();
        }
    }

    private PaimonTableFileContentResponse readDataManifestContent(
            Long catalogId,
            String databaseName,
            String tableName,
            String path) throws Exception {
        String tablePath = resolveTablePath(catalogId, databaseName, tableName);
        try (Catalog catalog = createPaimonCatalog(catalogId)) {
            Table table = catalog.getTable(Identifier.create(databaseName, tableName));
            if (!(table instanceof FileStoreTable fileStoreTable)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "当前 Paimon 表类型暂不支持解析 manifest");
            }
            String manifestName = fileName(path);
            List<ManifestEntry> entries = fileStoreTable.store().manifestFileFactory().create().read(
                    manifestName,
                    null,
                    null,
                    null,
                    row -> true,
                    entry -> true
            );
            List<Map<String, Object>> rows = entries.stream()
                    .limit(MAX_FILE_ENTRIES)
                    .map(entry -> toManifestRow(fileStoreTable, entry))
                    .toList();
            return PaimonTableFileContentResponse.builder()
                    .databaseName(databaseName)
                    .tableName(tableName)
                    .tablePath(tablePath)
                    .path(path)
                    .name(manifestName)
                    .contentType("application/x-paimon-manifest")
                    .size(null)
                    .truncated(entries.size() > MAX_FILE_ENTRIES)
                    .viewable(true)
                    .columns(List.of(
                            "kind",
                            "partition",
                            "bucket",
                            "level",
                            "file_name",
                            "file_size",
                            "row_count",
                            "schema_id",
                            "min_sequence_number",
                            "max_sequence_number",
                            "external_path",
                            "extra_files"
                    ))
                    .rows(rows)
                    .message("manifest")
                    .build();
        }
    }

    private PaimonTableFileContentResponse readIndexManifestContent(
            Long catalogId,
            String databaseName,
            String tableName,
            String path) throws Exception {
        String tablePath = resolveTablePath(catalogId, databaseName, tableName);
        try (Catalog catalog = createPaimonCatalog(catalogId)) {
            Table table = catalog.getTable(Identifier.create(databaseName, tableName));
            if (!(table instanceof FileStoreTable fileStoreTable)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "当前 Paimon 表类型暂不支持解析 index manifest");
            }
            String manifestName = fileName(path);
            List<IndexManifestEntry> entries = fileStoreTable.store().indexManifestFileFactory().create().read(
                    manifestName,
                    null,
                    row -> true,
                    entry -> true
            );
            List<Map<String, Object>> rows = entries.stream()
                    .limit(MAX_FILE_ENTRIES)
                    .map(this::toIndexManifestRow)
                    .toList();
            return PaimonTableFileContentResponse.builder()
                    .databaseName(databaseName)
                    .tableName(tableName)
                    .tablePath(tablePath)
                    .path(path)
                    .name(manifestName)
                    .contentType("application/x-paimon-index-manifest")
                    .size(null)
                    .truncated(entries.size() > MAX_FILE_ENTRIES)
                    .viewable(true)
                    .columns(List.of(
                            "kind",
                            "partition",
                            "bucket",
                            "index_type",
                            "file_name",
                            "file_size",
                            "row_count",
                            "external_path",
                            "dv_ranges"
                    ))
                    .rows(rows)
                    .message("index-manifest")
                    .build();
        }
    }

    private PaimonTableFileContentResponse readIndexFileContent(
            Long catalogId,
            String databaseName,
            String tableName,
            String path) throws Exception {
        String tablePath = resolveTablePath(catalogId, databaseName, tableName);
        try (Catalog catalog = createPaimonCatalog(catalogId)) {
            Table table = catalog.getTable(Identifier.create(databaseName, tableName));
            if (!(table instanceof FileStoreTable fileStoreTable)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "当前 Paimon 表类型暂不支持解析 index 文件");
            }
            String indexFileName = fileName(path);
            IndexManifestEntry matchedEntry = findIndexManifestEntry(fileStoreTable, indexFileName)
                    .orElseThrow(() -> new BusinessException(ResultCode.NOT_FOUND.getCode(), "未找到 index 文件元数据: " + indexFileName));
            IndexFileMeta indexFile = matchedEntry.indexFile();
            List<Map<String, Object>> rows = List.of();
            String message = "当前 index 类型暂不支持结构化解析: " + indexFile.indexType();
            if ("HASH".equalsIgnoreCase(indexFile.indexType())) {
                rows = fileStoreTable.store()
                        .newIndexFileHandler()
                        .hashIndex(matchedEntry.partition(), matchedEntry.bucket())
                        .readList(indexFile)
                        .stream()
                        .limit(MAX_FILE_ENTRIES)
                        .map(value -> {
                            Map<String, Object> row = new LinkedHashMap<>();
                            row.put("position", value);
                            return row;
                        })
                        .toList();
                message = "hash-index";
            }
            return PaimonTableFileContentResponse.builder()
                    .databaseName(databaseName)
                    .tableName(tableName)
                    .tablePath(tablePath)
                    .path(path)
                    .name(indexFileName)
                    .contentType("application/x-paimon-index")
                    .size(indexFile.fileSize())
                    .truncated(rows.size() >= MAX_FILE_ENTRIES && indexFile.rowCount() > MAX_FILE_ENTRIES)
                    .viewable(true)
                    .columns(List.of("position"))
                    .rows(rows)
                    .message(message)
                    .build();
        }
    }

    private Optional<IndexManifestEntry> findIndexManifestEntry(
            FileStoreTable table,
            String indexFileName) throws Exception {
        var handler = table.store().newIndexFileHandler();
        Optional<IndexManifestEntry> current = handler.scanEntries().stream()
                .filter(entry -> entry.indexFile() != null && indexFileName.equals(entry.indexFile().fileName()))
                .findFirst();
        if (current.isPresent()) {
            return current;
        }

        var indexManifest = table.store().indexManifestFileFactory().create();
        FileStatus[] files = indexManifest.fileIO().listStatus(table.store().pathFactory().manifestPath());
        for (FileStatus file : files) {
            String name = file.getPath().getName();
            if (!name.startsWith("index-manifest-")) {
                continue;
            }
            try {
                Optional<IndexManifestEntry> historical = indexManifest.read(name).stream()
                        .filter(entry -> entry.indexFile() != null && indexFileName.equals(entry.indexFile().fileName()))
                        .findFirst();
                if (historical.isPresent()) {
                    return historical;
                }
            } catch (RuntimeException ignored) {
                // A single expired or corrupt historical manifest must not hide other usable metadata.
            }
        }
        return Optional.empty();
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

    private String resolveTablePath(Long catalogId, String databaseName, String tableName) throws Exception {
        try (Catalog catalog = createPaimonCatalog(catalogId)) {
            Table table = catalog.getTable(Identifier.create(databaseName, tableName));
            if (table instanceof FileStoreTable fileStoreTable) {
                String path = stringValue(fileStoreTable.options().get("path"));
                if (path != null && !path.isBlank()) {
                    return path;
                }
            }
        }
        PaimonCatalog catalogConfig = paimonCatalogService.getRequiredRuntimeCatalog(catalogId);
        String warehouse = catalogConfig.getWarehouse();
        if (warehouse == null || warehouse.isBlank()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Paimon Catalog 未配置 Warehouse");
        }
        return ensureNoTrailingSlash(warehouse) + "/" + databaseName + ".db/" + tableName;
    }

    private boolean isDataManifestPath(String path) {
        String name = fileName(path);
        return path.startsWith("manifest/")
                && name.startsWith("manifest-")
                && !name.startsWith("manifest-list-")
                && !name.startsWith("index-manifest-");
    }

    private boolean isManifestListPath(String path) {
        return path.startsWith("manifest/") && fileName(path).startsWith("manifest-list-");
    }

    private boolean isIndexManifestPath(String path) {
        String name = fileName(path);
        return path.startsWith("manifest/") && name.startsWith("index-manifest-");
    }

    private boolean isIndexFilePath(String path) {
        return path.startsWith("index/") && fileName(path).startsWith("index-");
    }

    private Map<String, Object> toManifestRow(FileStoreTable table, ManifestEntry entry) {
        DataFileMeta file = entry.file();
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("kind", entry.kind() == null ? null : entry.kind().name());
        row.put("partition", entry.partition() == null || entry.partition().getFieldCount() == 0 ? "" : entry.partition().toString());
        row.put("bucket", entry.bucket());
        row.put("level", entry.level());
        row.put("file_name", entry.fileName());
        row.put("file_path", dataFilePath(table, entry));
        row.put("file_size", file == null ? null : file.fileSize());
        row.put("row_count", entry.rowCount());
        row.put("schema_id", file == null ? null : file.schemaId());
        row.put("min_sequence_number", file == null ? null : file.minSequenceNumber());
        row.put("max_sequence_number", file == null ? null : file.maxSequenceNumber());
        row.put("external_path", entry.externalPath());
        row.put("extra_files", entry.extraFiles());
        return row;
    }

    private PaimonSnapshotLineageResponse.DataFileNode toDataFileNode(FileStoreTable table, ManifestEntry entry) {
        DataFileMeta file = entry.file();
        return PaimonSnapshotLineageResponse.DataFileNode.builder()
                .kind(entry.kind() == null ? null : entry.kind().name())
                .partition(entry.partition() == null || entry.partition().getFieldCount() == 0 ? "" : entry.partition().toString())
                .bucket(entry.bucket())
                .level(entry.level())
                .fileName(entry.fileName())
                .filePath(dataFilePath(table, entry))
                .fileSize(file == null ? null : file.fileSize())
                .rowCount(entry.rowCount())
                .schemaId(file == null ? null : file.schemaId())
                .minSequenceNumber(file == null ? null : file.minSequenceNumber())
                .maxSequenceNumber(file == null ? null : file.maxSequenceNumber())
                .externalPath(entry.externalPath())
                .extraFiles(entry.extraFiles())
                .build();
    }

    private String dataFilePath(FileStoreTable table, ManifestEntry entry) {
        String tableRoot = table.store().pathFactory().root().toString();
        String resolvedPath = table.store().pathFactory()
                .createDataFilePathFactory(entry.partition(), entry.bucket())
                .toPath(entry)
                .toString();
        String prefix = tableRoot.endsWith("/") ? tableRoot : tableRoot + "/";
        return resolvedPath.startsWith(prefix) ? resolvedPath.substring(prefix.length()) : null;
    }

    private Map<String, Object> toManifestFileMetaRow(ManifestFileMeta meta) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("file_name", meta.fileName());
        row.put("file_size", meta.fileSize());
        row.put("added_files", meta.numAddedFiles());
        row.put("deleted_files", meta.numDeletedFiles());
        row.put("schema_id", meta.schemaId());
        row.put("min_bucket", meta.minBucket());
        row.put("max_bucket", meta.maxBucket());
        row.put("min_level", meta.minLevel());
        row.put("max_level", meta.maxLevel());
        row.put("min_row_id", meta.minRowId());
        row.put("max_row_id", meta.maxRowId());
        return row;
    }

    private Map<String, Object> toIndexManifestRow(IndexManifestEntry entry) {
        IndexFileMeta file = entry.indexFile();
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("kind", entry.kind() == null ? null : entry.kind().name());
        row.put("partition", entry.partition() == null || entry.partition().getFieldCount() == 0 ? "" : entry.partition().toString());
        row.put("bucket", entry.bucket());
        row.put("index_type", file == null ? null : file.indexType());
        row.put("file_name", file == null ? null : file.fileName());
        row.put("file_size", file == null ? null : file.fileSize());
        row.put("row_count", file == null ? null : file.rowCount());
        row.put("external_path", file == null ? null : file.externalPath());
        row.put("dv_ranges", file == null ? null : file.dvRanges());
        return row;
    }

    private String fileName(String path) {
        String normalized = path.endsWith("/") ? path.substring(0, path.length() - 1) : path;
        int slash = normalized.lastIndexOf('/');
        return slash < 0 ? normalized : normalized.substring(slash + 1);
    }

    private String ensureNoTrailingSlash(String value) {
        String normalized = value;
        while (normalized.endsWith("/")) {
            normalized = normalized.substring(0, normalized.length() - 1);
        }
        return normalized;
    }

    private String stringValue(Object value) {
        return value == null ? null : String.valueOf(value);
    }
}
