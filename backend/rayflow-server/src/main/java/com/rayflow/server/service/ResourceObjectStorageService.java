package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.config.properties.RayflowArtifactProperties;
import com.rayflow.server.model.constants.BuiltinResourceNames;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.response.platform.ObjectStorageContentResponse;
import com.rayflow.server.model.response.platform.ObjectStorageEntryResponse;
import com.rayflow.server.model.response.platform.ObjectStorageListResponse;
import io.minio.GetObjectArgs;
import io.minio.GetObjectResponse;
import io.minio.ListObjectsArgs;
import io.minio.MinioClient;
import io.minio.Result;
import io.minio.StatObjectArgs;
import io.minio.StatObjectResponse;
import io.minio.messages.Item;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;

@Service
@RequiredArgsConstructor
public class ResourceObjectStorageService {

    private static final int MAX_FILE_ENTRIES = 1000;
    private static final int MAX_FILE_CONTENT_BYTES = 256 * 1024;
    private static final List<String> WORKSPACE_ROOTS = List.of("flink-jars/", "lakehouse/", "outputs/");

    private final RayflowArtifactProperties artifactProperties;
    private final TenantAccessService tenantAccessService;

    public ObjectStorageListResponse listObjects(String path) {
        Tenant tenant = tenantAccessService.requireCurrentTenant();
        String bucket = artifactProperties.s3().bucket();
        String currentPath = normalizeDirectoryPath(path);
        if (!StringUtils.hasText(currentPath)) {
            return ObjectStorageListResponse.builder()
                    .bucket(bucket)
                    .currentPath("")
                    .parentPath("")
                    .currentUri("s3://" + bucket + "/")
                    .entries(workspaceRootEntries(bucket, tenant))
                    .build();
        }
        WorkspacePrefix workspacePrefix = resolveWorkspacePrefix(tenant, currentPath);
        String relativePath = currentPath.substring(workspacePrefix.virtualRoot().length());
        String objectPrefix = workspacePrefix.physicalRoot() + relativePath;
        try {
            Iterable<Result<Item>> results = client().listObjects(ListObjectsArgs.builder()
                    .bucket(bucket)
                    .prefix(objectPrefix)
                    .recursive(false)
                    .build());
            List<ObjectStorageEntryResponse> entries = new ArrayList<>();
            for (Result<Item> result : results) {
                Item item = result.get();
                String objectName = item.objectName();
                if (!StringUtils.hasText(objectName) || objectName.equals(objectPrefix)) {
                    continue;
                }
                entries.add(toEntry(bucket, workspacePrefix, item, objectPrefix));
                if (entries.size() >= MAX_FILE_ENTRIES) {
                    break;
                }
            }
            entries.sort(Comparator
                    .comparing((ObjectStorageEntryResponse entry) -> !"directory".equals(entry.getType()))
                    .thenComparing(ObjectStorageEntryResponse::getName));
            return ObjectStorageListResponse.builder()
                    .bucket(bucket)
                    .currentPath(currentPath)
                    .parentPath(parentPath(currentPath))
                    .currentUri("s3://" + bucket + "/" + objectPrefix)
                    .entries(entries)
                    .build();
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "读取工作空间对象目录失败: " + e.getMessage());
        }
    }

    public ObjectStorageContentResponse previewObject(String path) {
        Tenant tenant = tenantAccessService.requireCurrentTenant();
        String bucket = artifactProperties.s3().bucket();
        String relativePath = normalizeFilePath(path);
        WorkspacePrefix workspacePrefix = resolveWorkspacePrefix(tenant, relativePath);
        String objectKey = workspacePrefix.physicalRoot() + relativePath.substring(workspacePrefix.virtualRoot().length());
        try (GetObjectResponse response = client().getObject(GetObjectArgs.builder()
                .bucket(bucket)
                .object(objectKey)
                .build())) {
            byte[] bytes = readPreviewBytes(response);
            boolean truncated = bytes.length > MAX_FILE_CONTENT_BYTES;
            byte[] previewBytes = truncated ? Arrays.copyOf(bytes, MAX_FILE_CONTENT_BYTES) : bytes;
            String contentType = response.headers() == null ? null : response.headers().get("Content-Type");
            boolean viewable = isTextContent(previewBytes, contentType, relativePath);
            return ObjectStorageContentResponse.builder()
                    .bucket(bucket)
                    .path(relativePath)
                    .uri("s3://" + bucket + "/" + objectKey)
                    .name(fileName(relativePath))
                    .contentType(contentType)
                    .size(response.headers() == null ? null : parseLong(response.headers().get("Content-Length")))
                    .truncated(truncated)
                    .viewable(viewable)
                    .content(viewable ? new String(previewBytes, StandardCharsets.UTF_8) : null)
                    .message(viewable ? "ok" : "当前文件不是可直接预览的文本文件")
                    .build();
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "读取工作空间对象内容失败: " + e.getMessage());
        }
    }

    public ResponseEntity<InputStreamResource> downloadObject(String path) {
        Tenant tenant = tenantAccessService.requireCurrentTenant();
        String bucket = artifactProperties.s3().bucket();
        String relativePath = normalizeFilePath(path);
        WorkspacePrefix workspacePrefix = resolveWorkspacePrefix(tenant, relativePath);
        String objectKey = workspacePrefix.physicalRoot() + relativePath.substring(workspacePrefix.virtualRoot().length());
        try {
            StatObjectResponse stat = client().statObject(StatObjectArgs.builder()
                    .bucket(bucket)
                    .object(objectKey)
                    .build());
            GetObjectResponse response = client().getObject(GetObjectArgs.builder()
                    .bucket(bucket)
                    .object(objectKey)
                    .build());
            return ResponseEntity.ok()
                    .contentType(parseMediaType(stat.contentType()))
                    .contentLength(stat.size())
                    .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment()
                            .filename(fileName(relativePath), StandardCharsets.UTF_8)
                            .build()
                            .toString())
                    .body(new InputStreamResource(response));
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "下载工作空间对象失败: " + e.getMessage());
        }
    }

    private ObjectStorageEntryResponse toEntry(String bucket, WorkspacePrefix workspacePrefix, Item item, String objectPrefix) {
        String objectName = item.objectName();
        boolean directory = item.isDir() || objectName.endsWith("/");
        String relativePath = workspacePrefix.virtualRoot() + objectName.substring(Math.min(workspacePrefix.physicalRoot().length(), objectName.length()));
        String relativeName = objectName.substring(Math.min(objectPrefix.length(), objectName.length()));
        String name = directory ? trimTrailingSlash(relativeName) : fileName(relativeName);
        if (!StringUtils.hasText(name)) {
            name = directory ? trimTrailingSlash(relativePath) : fileName(relativePath);
        }
        return ObjectStorageEntryResponse.builder()
                .name(name)
                .path(relativePath)
                .uri("s3://" + bucket + "/" + objectName)
                .type(directory ? "directory" : "file")
                .size(directory ? null : item.size())
                .etag(item.etag())
                .lastModified(item.lastModified() == null ? null : OffsetDateTime.from(item.lastModified()))
                .build();
    }

    private MinioClient client() {
        RayflowArtifactProperties.S3 s3 = artifactProperties.s3();
        return MinioClient.builder()
                .endpoint(s3.endpoint())
                .credentials(s3.accessKey(), s3.secretKey())
                .region(s3.region())
                .build();
    }

    private static List<ObjectStorageEntryResponse> workspaceRootEntries(String bucket, Tenant tenant) {
        return workspacePrefixes(tenant).stream()
                .map(prefix -> ObjectStorageEntryResponse.builder()
                        .name(trimTrailingSlash(prefix.virtualRoot()))
                        .path(prefix.virtualRoot())
                        .uri("s3://" + bucket + "/" + prefix.physicalRoot())
                        .type("directory")
                        .build())
                .toList();
    }

    private static WorkspacePrefix resolveWorkspacePrefix(Tenant tenant, String path) {
        return workspacePrefixes(tenant).stream()
                .filter(prefix -> path.equals(trimTrailingSlash(prefix.virtualRoot())) || path.startsWith(prefix.virtualRoot()))
                .findFirst()
                .orElseThrow(() -> new BusinessException(ResultCode.BAD_REQUEST.getCode(), "只能浏览当前工作空间的内置对象目录"));
    }

    private static List<WorkspacePrefix> workspacePrefixes(Tenant tenant) {
        String tenantSlug = sanitizePathPart(tenant.getTenantSlug());
        return WORKSPACE_ROOTS.stream()
                .map(root -> new WorkspacePrefix(root, root + tenantSlug + "/"))
                .toList();
    }

    static boolean isWorkspaceArtifactUri(String storageUri, String bucket) {
        try {
            URI uri = URI.create(storageUri);
            String path = uri.getPath();
            return bucket.equals(uri.getHost()) && path != null
                    && WORKSPACE_ROOTS.stream().anyMatch(root -> path.startsWith("/" + root));
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    static boolean ownsArtifactUri(Tenant tenant, String bucket, String storageUri) {
        URI uri;
        try {
            uri = URI.create(storageUri);
        } catch (IllegalArgumentException e) {
            return false;
        }
        if (!"s3".equals(uri.getScheme()) || !bucket.equals(uri.getHost())
                || uri.getRawQuery() != null || uri.getRawFragment() != null) return false;
        String path = uri.getPath();
        if (path == null || !path.startsWith("/") || !path.equals(uri.getRawPath())
                || path.startsWith("/" + BuiltinResourceNames.SYSTEM_JAR_OBJECT_PREFIX)
                || !path.toLowerCase(Locale.ROOT).endsWith(".jar")
                || Arrays.stream(path.split("/")).anyMatch(segment -> ".".equals(segment) || "..".equals(segment))) {
            return false;
        }
        return workspacePrefixes(tenant).stream()
                .anyMatch(prefix -> path.startsWith("/" + prefix.physicalRoot()));
    }

    private static String sanitizePathPart(String value) {
        if (!StringUtils.hasText(value)) {
            return "unknown";
        }
        return value.trim().replaceAll("[^A-Za-z0-9._-]", "-");
    }

    private static String normalizeDirectoryPath(String path) {
        if (!StringUtils.hasText(path)) {
            return "";
        }
        String normalized = normalizePath(path);
        return normalized.endsWith("/") ? normalized : normalized + "/";
    }

    private static String normalizeFilePath(String path) {
        String normalized = normalizePath(path);
        if (!StringUtils.hasText(normalized) || normalized.endsWith("/")) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "对象路径不能为空或目录路径");
        }
        return normalized;
    }

    private static String normalizePath(String path) {
        if (!StringUtils.hasText(path)) {
            return "";
        }
        String normalized = path.trim().replace("\\", "/").replaceAll("/+", "/");
        while (normalized.startsWith("/")) {
            normalized = normalized.substring(1);
        }
        if (normalized.contains("..")) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "对象路径不允许包含 ..");
        }
        return normalized;
    }

    private static String parentPath(String path) {
        String normalized = trimTrailingSlash(path);
        if (!StringUtils.hasText(normalized) || !normalized.contains("/")) {
            return "";
        }
        return normalized.substring(0, normalized.lastIndexOf('/') + 1);
    }

    private static String trimTrailingSlash(String value) {
        String result = value == null ? "" : value;
        while (result.endsWith("/")) {
            result = result.substring(0, result.length() - 1);
        }
        return result;
    }

    private static String fileName(String path) {
        String normalized = trimTrailingSlash(path);
        int index = normalized.lastIndexOf('/');
        return index >= 0 ? normalized.substring(index + 1) : normalized;
    }

    private record WorkspacePrefix(String virtualRoot, String physicalRoot) {
    }

    private static Long parseLong(String value) {
        if (!StringUtils.hasText(value)) {
            return null;
        }
        try {
            return Long.parseLong(value);
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static byte[] readPreviewBytes(GetObjectResponse response) throws java.io.IOException {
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

    private static boolean isTextContent(byte[] bytes, String contentType, String path) {
        String lowerType = contentType == null ? "" : contentType.toLowerCase();
        String lowerPath = path.toLowerCase();
        if (lowerType.startsWith("text/") || lowerType.contains("json") || lowerType.contains("xml")) {
            return true;
        }
        if (lowerPath.endsWith(".json") || lowerPath.endsWith(".txt") || lowerPath.endsWith(".csv")
                || lowerPath.endsWith(".log") || lowerPath.endsWith(".yaml") || lowerPath.endsWith(".yml")
                || lowerPath.endsWith(".sql") || lowerPath.endsWith(".properties")) {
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

    private static MediaType parseMediaType(String contentType) {
        if (!StringUtils.hasText(contentType)) {
            return MediaType.APPLICATION_OCTET_STREAM;
        }
        try {
            return MediaType.parseMediaType(contentType);
        } catch (Exception e) {
            return MediaType.APPLICATION_OCTET_STREAM;
        }
    }
}
