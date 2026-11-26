package com.rayflow.server.service.submit;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.config.properties.RayflowArtifactProperties;
import io.minio.GetObjectArgs;
import io.minio.GetPresignedObjectUrlArgs;
import io.minio.MinioClient;
import io.minio.http.Method;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.concurrent.TimeUnit;

@Component
@RequiredArgsConstructor
@Slf4j
public class S3JarResolver {

    private final RayflowArtifactProperties artifactProperties;

    public String presignDownloadUrl(String s3Uri) {
        S3Object object = parseArtifactObject(s3Uri);
        try {
            return minioClient().getPresignedObjectUrl(GetPresignedObjectUrlArgs.builder()
                    .method(Method.GET)
                    .bucket(object.bucket())
                    .object(object.objectKey())
                    .expiry(6, TimeUnit.HOURS)
                    .build());
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "生成 JAR 下载地址失败: " + e.getMessage());
        }
    }

    public Path downloadToTempFile(String s3Uri) {
        S3Object object = parseArtifactObject(s3Uri);
        Path tempFile = null;
        boolean downloaded = false;
        try {
            String filename = object.objectKey().substring(object.objectKey().lastIndexOf('/') + 1);
            String suffix = filename.toLowerCase().endsWith(".jar") ? ".jar" : "-" + filename;
            try (InputStream inputStream = minioClient().getObject(GetObjectArgs.builder()
                    .bucket(object.bucket())
                    .object(object.objectKey())
                    .build())) {
                tempFile = Files.createTempFile("rayflow-job-", suffix);
                Files.copy(inputStream, tempFile, StandardCopyOption.REPLACE_EXISTING);
            }
            downloaded = true;
            return tempFile;
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "下载 JAR 资源失败: " + e.getMessage(), e);
        } finally {
            if (!downloaded && tempFile != null) {
                try {
                    Files.deleteIfExists(tempFile);
                } catch (IOException | SecurityException e) {
                    log.warn("Failed to remove incomplete JAR download: {}", tempFile, e);
                }
            }
        }
    }

    private S3Object parseArtifactObject(String s3Uri) {
        if (!StringUtils.hasText(s3Uri) || !s3Uri.trim().startsWith("s3://")) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "JAR URI 必须使用 s3://");
        }
        try {
            URI uri = URI.create(s3Uri.trim());
            String bucket = uri.getHost();
            String objectKey = uri.getPath() == null ? "" : uri.getPath().replaceFirst("^/", "");
            if (!StringUtils.hasText(bucket) || !StringUtils.hasText(objectKey)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "JAR URI 不合法: " + s3Uri);
            }
            if (!artifactProperties.s3().bucket().equals(bucket)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                        "JAR URI 必须位于平台 Artifact Bucket: " + artifactProperties.s3().bucket());
            }
            return new S3Object(bucket, objectKey);
        } catch (IllegalArgumentException e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "JAR URI 不合法: " + s3Uri);
        }
    }

    private MinioClient minioClient() {
        RayflowArtifactProperties.S3 s3 = artifactProperties.s3();
        return MinioClient.builder()
                .endpoint(s3.endpoint())
                .credentials(s3.accessKey(), s3.secretKey())
                .region(s3.region())
                .build();
    }

    private record S3Object(String bucket, String objectKey) {
    }
}
