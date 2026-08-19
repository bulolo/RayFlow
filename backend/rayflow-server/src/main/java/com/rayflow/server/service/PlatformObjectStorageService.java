package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.config.properties.RayflowArtifactProperties;
import com.rayflow.server.model.constants.BuiltinResourceNames;
import com.rayflow.server.model.response.platform.ObjectStorageBucketResponse;
import com.rayflow.server.model.response.platform.ObjectStorageContentResponse;
import com.rayflow.server.model.response.platform.ObjectStorageEntryResponse;
import com.rayflow.server.model.response.platform.ObjectStorageListResponse;
import io.minio.BucketExistsArgs;
import io.minio.GetObjectArgs;
import io.minio.GetObjectResponse;
import io.minio.ListBucketsArgs;
import io.minio.ListObjectsArgs;
import io.minio.MinioClient;
import io.minio.RemoveObjectArgs;
import io.minio.PutObjectArgs;
import io.minio.Result;
import io.minio.StatObjectArgs;
import io.minio.StatObjectResponse;
import io.minio.messages.Bucket;
import io.minio.messages.Item;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.multipart.MultipartFile;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.DigestInputStream;
import java.security.MessageDigest;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.HexFormat;

@Service
@RequiredArgsConstructor
public class PlatformObjectStorageService {

    private static final int MAX_FILE_ENTRIES = 1000;
    private static final int MAX_FILE_CONTENT_BYTES = 256 * 1024;
    private static final long MAX_UPLOAD_BYTES = 256L * 1024 * 1024;

    private final RayflowArtifactProperties artifactProperties;
    private final TenantAccessService tenantAccessService;
    private final FlinkJarResourceService flinkJarResourceService;

    public List<ObjectStorageBucketResponse> listBuckets() {
        tenantAccessService.requirePlatformAdmin();
        try {
            return client().listBuckets(ListBucketsArgs.builder().build()).stream()
                    .map(this::toBucket)
                    .sorted(Comparator.comparing(ObjectStorageBucketResponse::getBucket))
                    .toList();
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "读取对象存储 Bucket 列表失败: " + e.getMessage());
        }
    }

    public ObjectStorageListResponse listObjects(String bucket, String path) {
        tenantAccessService.requirePlatformAdmin();
        String normalizedBucket = normalizeBucket(bucket);
        String currentPath = normalizeDirectoryPath(path);
        List<ObjectStorageBucketResponse> buckets = listBuckets();
        ensureBucketExists(normalizedBucket);
        try {
            Iterable<Result<Item>> results = client().listObjects(ListObjectsArgs.builder()
                    .bucket(normalizedBucket)
                    .prefix(currentPath)
                    .recursive(false)
                    .build());
            List<ObjectStorageEntryResponse> entries = new ArrayList<>();
            for (Result<Item> result : results) {
                Item item = result.get();
                String objectName = item.objectName();
                if (!StringUtils.hasText(objectName) || objectName.equals(currentPath)) {
                    continue;
                }
                entries.add(toEntry(normalizedBucket, item, currentPath));
                if (entries.size() >= MAX_FILE_ENTRIES) {
                    break;
                }
            }
            entries.sort(Comparator
                    .comparing((ObjectStorageEntryResponse entry) -> !"directory".equals(entry.getType()))
                    .thenComparing(ObjectStorageEntryResponse::getName));
            return ObjectStorageListResponse.builder()
                    .bucket(normalizedBucket)
                    .buckets(buckets)
                    .currentPath(currentPath)
                    .parentPath(parentPath(currentPath))
                    .currentUri("s3://" + normalizedBucket + "/" + currentPath)
                    .entries(entries)
                    .build();
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "读取对象存储目录失败: " + e.getMessage());
        }
    }

    public ObjectStorageContentResponse previewObject(String bucket, String path) {
        tenantAccessService.requirePlatformAdmin();
        String normalizedBucket = normalizeBucket(bucket);
        String objectKey = normalizeFilePath(path);
        try (GetObjectResponse response = client().getObject(GetObjectArgs.builder()
                .bucket(normalizedBucket)
                .object(objectKey)
                .build())) {
            byte[] bytes = readPreviewBytes(response);
            boolean truncated = bytes.length > MAX_FILE_CONTENT_BYTES;
            byte[] previewBytes = truncated ? Arrays.copyOf(bytes, MAX_FILE_CONTENT_BYTES) : bytes;
            String contentType = response.headers() == null ? null : response.headers().get("Content-Type");
            boolean viewable = isTextContent(previewBytes, contentType, objectKey);
            return ObjectStorageContentResponse.builder()
                    .bucket(normalizedBucket)
                    .path(objectKey)
                    .uri("s3://" + normalizedBucket + "/" + objectKey)
                    .name(fileName(objectKey))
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
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "读取对象内容失败: " + e.getMessage());
        }
    }

    public void uploadObject(String bucket, String path, MultipartFile file, boolean overwrite) {
        tenantAccessService.requirePlatformAdmin();
        String normalizedBucket = normalizeBucket(bucket);
        String objectKey = normalizeFilePath(path);
        if (file == null || file.isEmpty()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "上传文件不能为空");
        }
        if (file.getSize() > MAX_UPLOAD_BYTES) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "上传文件不能超过 256 MB");
        }
        ensureBucketExists(normalizedBucket);
        if (objectExists(normalizedBucket, objectKey) && !overwrite) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "对象已存在，请确认后执行替换: " + objectKey);
        }
        if (objectKey.toLowerCase().endsWith(".jar")) {
            FlinkJarResourceService.validateJarArchive(file);
        }
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            try (InputStream input = file.getInputStream();
                 DigestInputStream digestInput = new DigestInputStream(input, digest)) {
                client().putObject(PutObjectArgs.builder()
                        .bucket(normalizedBucket)
                        .object(objectKey)
                        .stream(digestInput, file.getSize(), -1)
                        .contentType(StringUtils.hasText(file.getContentType())
                                ? file.getContentType()
                                : MediaType.APPLICATION_OCTET_STREAM_VALUE)
                        .build());
            }
            String storageUri = "s3://" + normalizedBucket + "/" + objectKey;
            String checksum = "sha256:" + HexFormat.of().formatHex(digest.digest());
            flinkJarResourceService.lambdaUpdate()
                    .eq(com.rayflow.server.model.entity.FlinkJarResource::getStorageUri, storageUri)
                    .set(com.rayflow.server.model.entity.FlinkJarResource::getChecksum, checksum)
                    .update();
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "上传对象失败: " + e.getMessage());
        }
    }

    public ResponseEntity<InputStreamResource> downloadObject(String bucket, String path) {
        tenantAccessService.requirePlatformAdmin();
        String normalizedBucket = normalizeBucket(bucket);
        String objectKey = normalizeFilePath(path);
        try {
            StatObjectResponse stat = client().statObject(StatObjectArgs.builder()
                    .bucket(normalizedBucket)
                    .object(objectKey)
                    .build());
            GetObjectResponse response = client().getObject(GetObjectArgs.builder()
                    .bucket(normalizedBucket)
                    .object(objectKey)
                    .build());
            MediaType mediaType = parseMediaType(stat.contentType());
            return ResponseEntity.ok()
                    .contentType(mediaType)
                    .contentLength(stat.size())
                    .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment()
                            .filename(fileName(objectKey), StandardCharsets.UTF_8)
                            .build()
                            .toString())
                    .body(new InputStreamResource(response));
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "下载对象失败: " + e.getMessage());
        }
    }

    public void deleteObject(String bucket, String path) {
        tenantAccessService.requirePlatformAdmin();
        String normalizedBucket = normalizeBucket(bucket);
        String objectKey = normalizeFilePath(path);
        assertMutableObject(normalizedBucket, objectKey);
        try {
            client().removeObject(RemoveObjectArgs.builder()
                    .bucket(normalizedBucket)
                    .object(objectKey)
                    .build());
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "删除对象失败: " + e.getMessage());
        }
    }

    private void assertMutableObject(String bucket, String objectKey) {
        if (isSystemObject(bucket, objectKey)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "系统内置 JAR 由平台维护，不能删除");
        }
    }

    private boolean isSystemObject(String bucket, String objectKey) {
        return artifactProperties.s3().bucket().equals(bucket)
                && objectKey.startsWith(BuiltinResourceNames.SYSTEM_JAR_OBJECT_PREFIX);
    }

    private ObjectStorageBucketResponse toBucket(Bucket bucket) {
        return ObjectStorageBucketResponse.builder()
                .bucket(bucket.name())
                .createdAt(bucket.creationDate() == null ? null : OffsetDateTime.from(bucket.creationDate()))
                .build();
    }

    private ObjectStorageEntryResponse toEntry(String bucket, Item item, String currentPath) {
        String objectName = item.objectName();
        boolean directory = item.isDir() || objectName.endsWith("/");
        String relative = objectName.substring(Math.min(currentPath.length(), objectName.length()));
        String name = directory ? trimTrailingSlash(relative) : fileName(relative);
        if (!StringUtils.hasText(name)) {
            name = directory ? trimTrailingSlash(objectName) : fileName(objectName);
        }
        return ObjectStorageEntryResponse.builder()
                .name(name)
                .path(objectName)
                .uri("s3://" + bucket + "/" + objectName)
                .type(directory ? "directory" : "file")
                .size(directory ? null : item.size())
                .etag(item.etag())
                .systemBuiltIn(isSystemObject(bucket, objectName))
                .lastModified(item.lastModified() == null ? null : OffsetDateTime.from(item.lastModified()))
                .build();
    }

    private void ensureBucketExists(String bucket) {
        try {
            boolean exists = client().bucketExists(BucketExistsArgs.builder().bucket(bucket).build());
            if (!exists) {
                throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "Bucket 不存在: " + bucket);
            }
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "检查 Bucket 失败: " + e.getMessage());
        }
    }

    private boolean objectExists(String bucket, String objectKey) {
        try {
            client().statObject(StatObjectArgs.builder().bucket(bucket).object(objectKey).build());
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private MinioClient client() {
        RayflowArtifactProperties.S3 s3 = artifactProperties.s3();
        return MinioClient.builder()
                .endpoint(s3.endpoint())
                .credentials(s3.accessKey(), s3.secretKey())
                .region(s3.region())
                .build();
    }

    private String normalizeBucket(String bucket) {
        String normalizedBucket = StringUtils.hasText(bucket) ? bucket.trim() : artifactProperties.s3().bucket();
        if (!StringUtils.hasText(normalizedBucket)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Bucket 不能为空");
        }
        return normalizedBucket;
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
