package com.rayflow.server.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.PaimonCatalog;
import com.rayflow.server.model.response.resource.PaimonTableFileContentResponse;
import com.rayflow.server.model.response.resource.PaimonTableFilesResponse;
import io.minio.GetObjectArgs;
import io.minio.GetObjectResponse;
import io.minio.ListObjectsArgs;
import io.minio.MinioClient;
import io.minio.Result;
import io.minio.messages.Item;
import lombok.RequiredArgsConstructor;
import org.apache.hadoop.conf.Configuration;
import org.apache.paimon.catalog.Catalog;
import org.apache.paimon.catalog.CatalogContext;
import org.apache.paimon.catalog.CatalogFactory;
import org.apache.paimon.catalog.Identifier;
import org.apache.paimon.data.InternalArray;
import org.apache.paimon.data.InternalMap;
import org.apache.paimon.data.InternalRow;
import org.apache.paimon.format.FileFormat;
import org.apache.paimon.format.FormatReaderFactory;
import org.apache.paimon.format.parquet.ParquetSchemaConverter;
import org.apache.paimon.format.parquet.ParquetUtil;
import org.apache.paimon.fileindex.FileIndexFormat;
import org.apache.paimon.fs.FileIO;
import org.apache.paimon.fs.Path;
import org.apache.paimon.options.Options;
import org.apache.paimon.reader.FileRecordReader;
import org.apache.paimon.reader.RecordReader;
import org.apache.paimon.table.FileStoreTable;
import org.apache.paimon.table.Table;
import org.apache.paimon.types.ArrayType;
import org.apache.paimon.types.DataType;
import org.apache.paimon.types.MapType;
import org.apache.paimon.types.MultisetType;
import org.apache.paimon.types.RowType;
import org.apache.paimon.utils.InternalRowUtils;
import org.springframework.stereotype.Service;

import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Service
@RequiredArgsConstructor
public class PaimonTableFileBrowserService {

    private static final int MAX_FILE_PAGE_SIZE = 500;
    private static final int MAX_FILE_CONTENT_BYTES = 256 * 1024;
    private static final int MAX_DATA_FILE_ROWS = 200;

    private final PaimonCatalogService paimonCatalogService;
    private final PaimonTableManifestReaderService paimonTableManifestReaderService;
    private final ObjectMapper objectMapper;

    public PaimonTableFilesResponse listTableFiles(
            Long catalogId,
            String databaseName,
            String tableName,
            String path,
            int page,
            int size) {
        String normalizedDatabase = requireIdentifier(databaseName, "databaseName");
        String normalizedTable = requireIdentifier(tableName, "tableName");
        String normalizedPath = normalizeRelativePath(path);
        int normalizedPage = Math.max(1, page);
        int normalizedSize = Math.max(1, Math.min(size, MAX_FILE_PAGE_SIZE));
        int scanLimit = Math.addExact(Math.multiplyExact(normalizedPage, normalizedSize), 1);
        try {
            PaimonCatalog catalogConfig = paimonCatalogService.getRequiredRuntimeCatalog(catalogId);
            String tablePath = resolveTablePath(catalogId, normalizedDatabase, normalizedTable);
            S3Location location = parseS3Location(tablePath);
            MinioClient client = createS3Client(catalogConfig);
            String basePrefix = ensureTrailingSlash(location.prefix());
            String currentPrefix = basePrefix + normalizedPath;
            Iterable<Result<Item>> results = client.listObjects(ListObjectsArgs.builder()
                    .bucket(location.bucket())
                    .prefix(currentPrefix)
                    .recursive(false)
                    .build());
            List<PaimonTableFilesResponse.Entry> entries = new ArrayList<>();
            for (Result<Item> result : results) {
                Item item = result.get();
                String relative = relativizeObjectName(basePrefix, item.objectName());
                if (relative.isBlank() || relative.equals(normalizedPath)) {
                    continue;
                }
                entries.add(toFileEntry(item, relative));
                if (entries.size() >= scanLimit) {
                    break;
                }
            }
            entries.sort(Comparator
                    .comparing((PaimonTableFilesResponse.Entry entry) -> !"directory".equals(entry.getType()))
                    .thenComparing(PaimonTableFilesResponse.Entry::getName));
            int fromIndex = Math.min((normalizedPage - 1) * normalizedSize, entries.size());
            int toIndex = Math.min(fromIndex + normalizedSize, entries.size());
            boolean hasMore = entries.size() > toIndex;
            List<PaimonTableFilesResponse.Entry> pageEntries = new ArrayList<>(entries.subList(fromIndex, toIndex));
            return PaimonTableFilesResponse.builder()
                    .databaseName(normalizedDatabase)
                    .tableName(normalizedTable)
                    .tablePath(tablePath)
                    .currentPath(normalizedPath)
                    .parentPath(parentPath(normalizedPath))
                    .page(normalizedPage)
                    .pageSize(normalizedSize)
                    .hasMore(hasMore)
                    .entries(pageEntries)
                    .build();
        } catch (Exception e) {
            throw paimonApiException("读取 Paimon Table 文件目录失败", e);
        }
    }

    public PaimonTableFileContentResponse getTableFileContent(
            Long catalogId,
            String databaseName,
            String tableName,
            String path) {
        String normalizedDatabase = requireIdentifier(databaseName, "databaseName");
        String normalizedTable = requireIdentifier(tableName, "tableName");
        String normalizedPath = normalizeFilePath(path);
        try {
            if (paimonTableManifestReaderService.supports(normalizedPath)) {
                return paimonTableManifestReaderService.readContent(catalogId, normalizedDatabase, normalizedTable, normalizedPath);
            }
            if (normalizedPath.toLowerCase().endsWith(".parquet.index")) {
                return readParquetIndexContent(catalogId, normalizedDatabase, normalizedTable, normalizedPath);
            }
            if (normalizedPath.toLowerCase().endsWith(".parquet")) {
                return readParquetContent(catalogId, normalizedDatabase, normalizedTable, normalizedPath);
            }
            PaimonCatalog catalogConfig = paimonCatalogService.getRequiredRuntimeCatalog(catalogId);
            String tablePath = resolveTablePath(catalogId, normalizedDatabase, normalizedTable);
            S3Location location = parseS3Location(tablePath);
            String objectKey = ensureTrailingSlash(location.prefix()) + normalizedPath;
            MinioClient client = createS3Client(catalogConfig);
            try (GetObjectResponse response = client.getObject(GetObjectArgs.builder()
                    .bucket(location.bucket())
                    .object(objectKey)
                    .build())) {
                byte[] bytes = readPreviewBytes(response);
                boolean truncated = bytes.length > MAX_FILE_CONTENT_BYTES;
                byte[] previewBytes = truncated ? Arrays.copyOf(bytes, MAX_FILE_CONTENT_BYTES) : bytes;
                String contentType = response.headers() == null ? null : response.headers().get("Content-Type");
                boolean viewable = isTextContent(previewBytes, contentType, normalizedPath);
                String content = viewable ? formatContent(previewBytes, contentType, normalizedPath) : null;
                String resolvedContentType = content != null && looksLikeJson(content)
                        ? "application/json"
                        : contentType;
                return PaimonTableFileContentResponse.builder()
                        .databaseName(normalizedDatabase)
                        .tableName(normalizedTable)
                        .tablePath(tablePath)
                        .path(normalizedPath)
                        .name(fileName(normalizedPath))
                        .contentType(resolvedContentType)
                        .size(response.headers() == null ? null : parseLong(response.headers().get("Content-Length")))
                        .truncated(truncated)
                        .viewable(viewable)
                        .content(content)
                        .message(viewable ? "ok" : "当前文件不是可直接预览的文本文件")
                        .build();
            }
        } catch (Exception e) {
            throw paimonApiException("读取 Paimon Table 文件内容失败", e);
        }
    }

    private PaimonTableFileContentResponse readParquetIndexContent(
            Long catalogId,
            String databaseName,
            String tableName,
            String relativePath) throws Exception {
        try (Catalog catalog = createPaimonCatalog(catalogId)) {
            Table table = catalog.getTable(Identifier.create(databaseName, tableName));
            if (!(table instanceof FileStoreTable fileStoreTable)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "当前表不是 Paimon FileStore 表");
            }

            String tablePath = stringValue(fileStoreTable.options().get("path"));
            if (tablePath == null || tablePath.isBlank()) {
                tablePath = ensureNoTrailingSlash(paimonCatalogService.getRequiredRuntimeCatalog(catalogId).getWarehouse())
                        + "/" + databaseName + ".db/" + tableName;
            }
            Path filePath = new Path(new Path(tablePath), relativePath);
            try (FileIO fileIO = FileIO.get(filePath, fileStoreTable.catalogEnvironment().catalogContext())) {
                long fileSize = fileIO.getFileSize(filePath);
                List<Map<String, Object>> rows = new ArrayList<>();
                try (FileIndexFormat.Reader reader = FileIndexFormat.createReader(
                        fileIO.newInputStream(filePath), fileStoreTable.rowType())) {
                    reader.readAll().forEach((columnName, indexes) -> indexes.forEach((indexType, payload) -> {
                        Map<String, Object> row = new LinkedHashMap<>();
                        row.put("column", columnName);
                        row.put("index_type", indexType);
                        row.put("payload_size", payload == null ? 0 : payload.length);
                        rows.add(row);
                    }));
                }
                return PaimonTableFileContentResponse.builder()
                        .databaseName(databaseName)
                        .tableName(tableName)
                        .tablePath(tablePath)
                        .path(relativePath)
                        .name(fileName(relativePath))
                        .contentType("application/x-paimon-file-index")
                        .size(fileSize)
                        .truncated(false)
                        .viewable(true)
                        .columns(List.of("column", "index_type", "payload_size"))
                        .rows(rows)
                        .message("展示 Paimon 列索引结构；索引载荷为内部二进制数据")
                        .build();
            }
        }
    }

    private PaimonTableFileContentResponse readParquetContent(
            Long catalogId,
            String databaseName,
            String tableName,
            String relativePath) throws Exception {
        try (Catalog catalog = createPaimonCatalog(catalogId)) {
            Table table = catalog.getTable(Identifier.create(databaseName, tableName));
            if (!(table instanceof FileStoreTable fileStoreTable)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "当前表不是 Paimon FileStore 表");
            }

            String tablePath = stringValue(fileStoreTable.options().get("path"));
            if (tablePath == null || tablePath.isBlank()) {
                tablePath = ensureNoTrailingSlash(paimonCatalogService.getRequiredRuntimeCatalog(catalogId).getWarehouse())
                        + "/" + databaseName + ".db/" + tableName;
            }
            Path filePath = new Path(new Path(tablePath), relativePath);
            Options formatOptions = new Options();
            fileStoreTable.options().forEach(formatOptions::set);

            try (FileIO fileIO = FileIO.get(filePath, fileStoreTable.catalogEnvironment().catalogContext())) {
                long fileSize = fileIO.getFileSize(filePath);
                RowType physicalRowType;
                try (var parquetReader = ParquetUtil.getParquetReader(fileIO, filePath, fileSize, formatOptions)) {
                    physicalRowType = ParquetSchemaConverter.convertToPaimonRowType(
                            parquetReader.getFooter().getFileMetaData().getSchema());
                }

                FileFormat fileFormat = FileFormat.fromIdentifier("parquet", formatOptions);
                FormatReaderFactory readerFactory = fileFormat.createReaderFactory(
                        physicalRowType, physicalRowType, List.of());
                List<String> columns = physicalRowType.getFieldNames();
                List<Map<String, Object>> rows = new ArrayList<>();
                boolean truncated = false;
                try (FileRecordReader<InternalRow> reader = readerFactory.createReader(new FormatReaderContext(
                        fileIO, filePath, fileSize))) {
                    RecordReader.RecordIterator<InternalRow> batch;
                    outer:
                    while ((batch = reader.readBatch()) != null) {
                        try {
                            InternalRow row;
                            while ((row = batch.next()) != null) {
                                if (rows.size() >= MAX_DATA_FILE_ROWS) {
                                    truncated = true;
                                    break outer;
                                }
                                rows.add(toPreviewRow(row, physicalRowType));
                            }
                        } finally {
                            batch.releaseBatch();
                        }
                    }
                }

                return PaimonTableFileContentResponse.builder()
                        .databaseName(databaseName)
                        .tableName(tableName)
                        .tablePath(tablePath)
                        .path(relativePath)
                        .name(fileName(relativePath))
                        .contentType("application/vnd.apache.parquet")
                        .size(fileSize)
                        .truncated(truncated)
                        .viewable(true)
                        .columns(columns)
                        .rows(rows)
                        .message(truncated ? "仅展示前 " + MAX_DATA_FILE_ROWS + " 行" : "ok")
                        .build();
            }
        }
    }

    private Map<String, Object> toPreviewRow(InternalRow row, RowType rowType) {
        Map<String, Object> values = new LinkedHashMap<>();
        for (int index = 0; index < rowType.getFieldCount(); index++) {
            DataType type = rowType.getTypeAt(index);
            Object value = InternalRowUtils.get(row, index, type);
            values.put(rowType.getFieldNames().get(index), toJsonValue(value, type));
        }
        return values;
    }

    private Object toJsonValue(Object value, DataType type) {
        if (value == null) {
            return null;
        }
        return switch (type.getTypeRoot()) {
            case CHAR, VARCHAR, DECIMAL, TIMESTAMP_WITHOUT_TIME_ZONE, TIMESTAMP_WITH_LOCAL_TIME_ZONE,
                    VARIANT, BLOB, VECTOR -> value.toString();
            case BINARY, VARBINARY -> Base64.getEncoder().encodeToString((byte[]) value);
            case DATE -> LocalDate.ofEpochDay(((Number) value).longValue()).toString();
            case ARRAY -> toJsonArray((InternalArray) value, ((ArrayType) type).getElementType());
            case MULTISET -> toJsonMultiset((InternalMap) value, (MultisetType) type);
            case MAP -> toJsonMap((InternalMap) value, (MapType) type);
            case ROW -> toPreviewRow((InternalRow) value, (RowType) type);
            default -> value;
        };
    }

    private List<Object> toJsonArray(InternalArray array, DataType elementType) {
        List<Object> values = new ArrayList<>(array.size());
        for (int index = 0; index < array.size(); index++) {
            values.add(toJsonValue(InternalRowUtils.get(array, index, elementType), elementType));
        }
        return values;
    }

    private Map<String, Object> toJsonMap(InternalMap map, MapType mapType) {
        Map<String, Object> values = new LinkedHashMap<>();
        InternalArray keys = map.keyArray();
        InternalArray mapValues = map.valueArray();
        for (int index = 0; index < map.size(); index++) {
            Object key = toJsonValue(InternalRowUtils.get(keys, index, mapType.getKeyType()), mapType.getKeyType());
            Object value = toJsonValue(
                    InternalRowUtils.get(mapValues, index, mapType.getValueType()), mapType.getValueType());
            values.put(String.valueOf(key), value);
        }
        return values;
    }

    private Map<String, Object> toJsonMultiset(InternalMap map, MultisetType multisetType) {
        Map<String, Object> values = new LinkedHashMap<>();
        InternalArray elements = map.keyArray();
        InternalArray counts = map.valueArray();
        for (int index = 0; index < map.size(); index++) {
            Object element = toJsonValue(
                    InternalRowUtils.get(elements, index, multisetType.getElementType()),
                    multisetType.getElementType());
            values.put(String.valueOf(element), counts.getInt(index));
        }
        return values;
    }

    private record FormatReaderContext(FileIO fileIO, Path filePath, long fileSize)
            implements FormatReaderFactory.Context {
        @Override
        public org.apache.paimon.utils.RoaringBitmap32 selection() {
            return null;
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

    private S3Location parseS3Location(String tablePath) {
        URI uri = URI.create(tablePath);
        if (!"s3".equalsIgnoreCase(uri.getScheme())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "当前文件浏览仅支持 s3:// Paimon 表路径");
        }
        String bucket = uri.getHost();
        String prefix = uri.getPath() == null ? "" : uri.getPath().replaceFirst("^/", "");
        if (bucket == null || bucket.isBlank() || prefix.isBlank()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Paimon 表 S3 路径不合法: " + tablePath);
        }
        return new S3Location(bucket, prefix);
    }

    private MinioClient createS3Client(PaimonCatalog catalog) {
        PaimonCatalogService.S3RuntimeConfig s3Config = paimonCatalogService.readS3RuntimeConfig(catalog);
        return MinioClient.builder()
                .endpoint(s3Config.endpoint())
                .credentials(s3Config.accessKey(), s3Config.secretKey())
                .build();
    }

    private String normalizeRelativePath(String path) {
        if (path == null || path.isBlank()) {
            return "";
        }
        String normalized = path.trim().replace("\\", "/").replaceAll("/+", "/");
        while (normalized.startsWith("/")) {
            normalized = normalized.substring(1);
        }
        if (normalized.contains("..")) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "文件路径不允许包含 ..");
        }
        return ensureTrailingSlash(normalized);
    }

    private String normalizeFilePath(String path) {
        if (path == null || path.isBlank()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "文件路径不能为空");
        }
        String normalized = path.trim().replace("\\", "/").replaceAll("/+", "/");
        while (normalized.startsWith("/")) {
            normalized = normalized.substring(1);
        }
        if (normalized.contains("..") || normalized.endsWith("/")) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "文件路径不合法");
        }
        return normalized;
    }

    private byte[] readPreviewBytes(GetObjectResponse response) throws java.io.IOException {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int maxBytes = MAX_FILE_CONTENT_BYTES + 1;
        int total = 0;
        int read;
        while ((read = response.read(buffer)) >= 0) {
            int allowed = Math.min(read, maxBytes - total);
            if (allowed > 0) {
                output.write(buffer, 0, allowed);
                total += allowed;
            }
            if (total >= maxBytes) {
                break;
            }
        }
        return output.toByteArray();
    }

    private boolean isTextContent(byte[] bytes, String contentType, String path) {
        String lowerType = contentType == null ? "" : contentType.toLowerCase();
        String lowerPath = path.toLowerCase();
        if (lowerType.startsWith("text/") || lowerType.contains("json") || lowerType.contains("xml")) {
            return true;
        }
        if (lowerPath.endsWith(".json") || lowerPath.endsWith(".txt") || lowerPath.endsWith(".csv")
                || lowerPath.endsWith(".log") || lowerPath.endsWith(".yaml") || lowerPath.endsWith(".yml")) {
            return true;
        }
        for (byte value : bytes) {
            int unsigned = value & 0xFF;
            if (unsigned == 0) {
                return false;
            }
            if (unsigned < 9 || (unsigned > 13 && unsigned < 32)) {
                return false;
            }
        }
        return true;
    }

    private String formatContent(byte[] bytes, String contentType, String path) {
        String content = new String(bytes, StandardCharsets.UTF_8);
        String lowerType = contentType == null ? "" : contentType.toLowerCase();
        String lowerPath = path.toLowerCase();
        if (lowerType.contains("json") || lowerPath.endsWith(".json") || looksLikeJson(content)) {
            try {
                JsonNode node = objectMapper.readTree(content);
                return objectMapper.writerWithDefaultPrettyPrinter().writeValueAsString(node);
            } catch (Exception ignored) {
                return content;
            }
        }
        return content;
    }

    private boolean looksLikeJson(String content) {
        String trimmed = content == null ? "" : content.trim();
        return (trimmed.startsWith("{") && trimmed.endsWith("}")) || (trimmed.startsWith("[") && trimmed.endsWith("]"));
    }

    private PaimonTableFilesResponse.Entry toFileEntry(Item item, String relativePath) {
        boolean directory = item.isDir() || relativePath.endsWith("/");
        String normalizedPath = directory ? ensureTrailingSlash(relativePath) : relativePath;
        String name = fileName(normalizedPath);
        OffsetDateTime lastModified = item.lastModified() == null ? null : item.lastModified().toOffsetDateTime();
        return PaimonTableFilesResponse.Entry.builder()
                .name(name)
                .path(normalizedPath)
                .type(directory ? "directory" : "file")
                .size(directory ? null : item.size())
                .lastModified(lastModified)
                .build();
    }

    private String relativizeObjectName(String basePrefix, String objectName) {
        if (objectName == null || !objectName.startsWith(basePrefix)) {
            return "";
        }
        return objectName.substring(basePrefix.length());
    }

    private String parentPath(String path) {
        if (path == null || path.isBlank()) {
            return "";
        }
        String normalized = path.endsWith("/") ? path.substring(0, path.length() - 1) : path;
        int slash = normalized.lastIndexOf('/');
        return slash < 0 ? "" : normalized.substring(0, slash + 1);
    }

    private String fileName(String path) {
        String normalized = path.endsWith("/") ? path.substring(0, path.length() - 1) : path;
        int slash = normalized.lastIndexOf('/');
        return slash < 0 ? normalized : normalized.substring(slash + 1);
    }

    private String ensureTrailingSlash(String value) {
        return value == null || value.isBlank() || value.endsWith("/") ? firstNonBlank(value, "") : value + "/";
    }

    private String ensureNoTrailingSlash(String value) {
        String normalized = value;
        while (normalized.endsWith("/")) {
            normalized = normalized.substring(0, normalized.length() - 1);
        }
        return normalized;
    }

    private String requireIdentifier(String value, String fieldName) {
        if (value == null || value.isBlank()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), fieldName + " 不能为空");
        }
        return value.trim();
    }

    private String firstNonBlank(String... values) {
        for (String value : values) {
            if (value != null && !value.isBlank()) {
                return value;
            }
        }
        return null;
    }

    private String stringValue(Object value) {
        return value == null ? null : String.valueOf(value);
    }

    private Long parseLong(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        try {
            return Long.parseLong(value);
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private BusinessException paimonApiException(String message, Exception e) {
        if (e instanceof BusinessException businessException) {
            return businessException;
        }
        return new BusinessException(ResultCode.BAD_REQUEST.getCode(), message + ": " + e.getMessage());
    }

    private record S3Location(String bucket, String prefix) {}
}
