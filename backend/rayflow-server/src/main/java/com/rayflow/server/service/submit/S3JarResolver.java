package com.rayflow.server.service.submit;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.config.properties.RayflowArtifactProperties;
import io.minio.GetObjectArgs;
import io.minio.MinioClient;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.io.InputStream;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;

@Component
@RequiredArgsConstructor
public class S3JarResolver {

    private final RayflowArtifactProperties artifactProperties;

    public Path downloadToTempFile(String s3Uri) {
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
            RayflowArtifactProperties.S3 s3 = artifactProperties.s3();
            if (!s3.bucket().equals(bucket)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "JAR URI 必须位于平台 Artifact Bucket: " + s3.bucket());
            }

            MinioClient client = MinioClient.builder()
                    .endpoint(s3.endpoint())
                    .credentials(s3.accessKey(), s3.secretKey())
                    .region(s3.region())
                    .build();
            String filename = objectKey.substring(objectKey.lastIndexOf('/') + 1);
            String suffix = filename.toLowerCase().endsWith(".jar") ? ".jar" : "-" + filename;
            Path tempFile = Files.createTempFile("rayflow-job-", suffix);
            try (InputStream inputStream = client.getObject(GetObjectArgs.builder()
                    .bucket(bucket)
                    .object(objectKey)
                    .build())) {
                Files.copy(inputStream, tempFile, StandardCopyOption.REPLACE_EXISTING);
            }
            return tempFile;
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "下载 JAR 资源失败: " + e.getMessage());
        }
    }
}
