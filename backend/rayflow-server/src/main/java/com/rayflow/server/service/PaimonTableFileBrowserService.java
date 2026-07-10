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
import org.apache.paimon.options.Options;
import org.apache.paimon.table.FileStoreTable;
import org.apache.paimon.table.Table;
import org.springframework.stereotype.Service;

import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;

@Service
@RequiredArgsConstructor
public class PaimonTableFileBrowserService {

    private static final int MAX_FILE_ENTRIES = 500;
    private static final int MAX_FILE_CONTENT_BYTES = 256 * 1024;

    private final PaimonCatalogService paimonCatalogService;
    private final PaimonTableManifestReaderService paimonTableManifestReaderService;
    private final ObjectMapper objectMapper;

    public PaimonTableFilesResponse listTableFiles(
            Long catalogId,
            String databaseName,
            String tableName,
            String path) {
        String normalizedDatabase = requireIdentifier(databaseName, "databaseName");
        String normalizedTable = requireIdentifier(tableName, "tableName");
        String normalizedPath = normalizeRelativePath(path);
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
                if (entries.size() >= MAX_FILE_ENTRIES) {
                    break;
                }
            }
            entries.sort(Comparator
                    .comparing((PaimonTableFilesResponse.Entry entry) -> !"directory".equals(entry.getType()))
                    .thenComparing(PaimonTableFilesResponse.Entry::getName));
            return PaimonTableFilesResponse.builder()
                    .databaseName(normalizedDatabase)
                    .tableName(normalizedTable)
                    .tablePath(tablePath)
                    .currentPath(normalizedPath)
                    .parentPath(parentPath(normalizedPath))
                    .entries(entries)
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
                return PaimonTableFileContentResponse.builder()
                        .databaseName(normalizedDatabase)
                        .tableName(normalizedTable)
                        .tablePath(tablePath)
                        .path(normalizedPath)
                        .name(fileName(normalizedPath))
                        .contentType(contentType)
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
