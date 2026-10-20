package com.rayflow.server.config;

import com.rayflow.server.config.properties.RayflowArtifactProperties;
import com.rayflow.server.model.constants.BuiltinResourceNames;
import com.rayflow.server.model.entity.FlinkJarResource;
import com.rayflow.server.model.enums.FlinkJarLoadTarget;
import com.rayflow.server.model.enums.ResourceStatus;
import com.rayflow.server.service.FlinkJarResourceService;
import io.minio.BucketExistsArgs;
import io.minio.GetObjectArgs;
import io.minio.MakeBucketArgs;
import io.minio.MinioClient;
import io.minio.PutObjectArgs;
import io.minio.StatObjectArgs;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.annotation.Order;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.io.InputStream;
import java.security.DigestInputStream;
import java.security.MessageDigest;
import java.util.HexFormat;

@Slf4j
@Component
@Order(35)
@RequiredArgsConstructor
@ConditionalOnProperty(name = "rayflow.bootstrap-flink-jar-resources.enabled", havingValue = "true", matchIfMissing = true)
public class BootstrapFlinkJarResourceInitializer implements ApplicationRunner {

    private static final String PLATFORM_SCOPE = "PLATFORM";
    private static final int STORAGE_CONNECT_ATTEMPTS = 30;
    private static final long STORAGE_CONNECT_RETRY_DELAY_MS = 2000L;
    private static final BuiltinJarSpec FLINK_WORD_COUNT_JAR = new BuiltinJarSpec(
            BuiltinResourceNames.FLINK_WORD_COUNT_JAR_RESOURCE,
            BuiltinResourceNames.FLINK_WORD_COUNT_JAR_VERSION,
            BuiltinResourceNames.FLINK_WORD_COUNT_JAR_OBJECT_KEY,
            FlinkJarLoadTarget.USER_LIB,
            "示例作业主包",
            "6e05f6c61960f9738fc292667ca6fe87e94d507d85154869b72376bf0c731eb7",
            null,
            "bootstrap/artifacts/" + BuiltinResourceNames.FLINK_WORD_COUNT_JAR_FILENAME);
    private static final BuiltinJarSpec FLINK_LEARNING_UDF_JAR = new BuiltinJarSpec(
            BuiltinResourceNames.FLINK_LEARNING_UDF_RESOURCE,
            BuiltinResourceNames.FLINK_LEARNING_UDF_VERSION,
            BuiltinResourceNames.FLINK_LEARNING_UDF_OBJECT_KEY,
            FlinkJarLoadTarget.USER_LIB,
            "Flink Java Scalar UDF 学习示例",
            "42b72cf963138c4127df51bd067bb5d06d9ccc649f9dba97db0dcd3fd4d95765",
            "2.2.1",
            "bootstrap/artifacts/" + BuiltinResourceNames.FLINK_LEARNING_UDF_FILENAME);
    // External dependencies are prepared in S3 by the dependency manager. Startup only
    // seeds the packaged demo; it must never require host-mounted extension JARs.
    private static final BuiltinJarSpec[] BUILTIN_JARS = { FLINK_WORD_COUNT_JAR, FLINK_LEARNING_UDF_JAR };

    private final FlinkJarResourceService flinkJarResourceService;
    private final RayflowArtifactProperties artifactProperties;

    @Override
    public void run(ApplicationArguments args) {
        MinioClient client = connectArtifactStorage();
        ensureBucket(client, artifactProperties.s3().bucket());
        ensureBucket(client, artifactProperties.s3().lakeBucket());
        for (BuiltinJarSpec spec : BUILTIN_JARS) {
            ensureBuiltinJar(client, spec);
        }
    }

    private void ensureBuiltinJar(MinioClient client, BuiltinJarSpec spec) {
        String checksum = calculateChecksum(spec);
        FlinkJarResource resource = flinkJarResourceService.lambdaQuery()
                .eq(FlinkJarResource::getResourceScope, PLATFORM_SCOPE)
                .eq(FlinkJarResource::getResourceName, spec.resourceName())
                .eq(FlinkJarResource::getResourceVersion, spec.resourceVersion())
                .last("LIMIT 1")
                .one();
        boolean legacyResource = false;
        if (resource == null && StringUtils.hasText(spec.legacyVersion())) {
            resource = flinkJarResourceService.lambdaQuery()
                    .eq(FlinkJarResource::getResourceScope, PLATFORM_SCOPE)
                    .eq(FlinkJarResource::getResourceName, spec.resourceName())
                    .eq(FlinkJarResource::getResourceVersion, spec.legacyVersion())
                    .last("LIMIT 1")
                    .one();
            legacyResource = resource != null;
        }
        String storageUri = "s3://" + artifactProperties.s3().bucket() + "/" + spec.objectKey();
        String objectKey = spec.objectKey();
        if (legacyResource && StringUtils.hasText(resource.getStorageUri())) {
            String bucketPrefix = "s3://" + artifactProperties.s3().bucket() + "/";
            if (resource.getStorageUri().startsWith(bucketPrefix)) {
                storageUri = resource.getStorageUri();
                objectKey = storageUri.substring(bucketPrefix.length());
            }
        }
        boolean existingObject = objectExists(client, objectKey);
        if (resource != null
                && spec.resourceVersion().equals(resource.getResourceVersion())
                && ResourceStatus.ACTIVE.value().equals(resource.getStatus())
                && storageUri.equals(resource.getStorageUri())
                && BuiltinResourceNames.FLINK_LINE.equals(resource.getCompatibleFlinkVersion())
                && spec.loadTarget().name().equals(resource.getLoadTarget())
                && spec.purpose().equals(resource.getPurpose())
                && !StringUtils.hasText(resource.getPluginDirectory())
                && StringUtils.hasText(resource.getChecksum())
                && existingObject) {
            return;
        }

        if (!existingObject) {
            uploadJar(client, spec);
            storageUri = "s3://" + artifactProperties.s3().bucket() + "/" + spec.objectKey();
        }
        if (resource == null) {
            resource = new FlinkJarResource();
            resource.setResourceName(spec.resourceName());
        }
        resource.setResourceVersion(spec.resourceVersion());

        resource.setResourceScope(PLATFORM_SCOPE);
        resource.setTenantId(null);
        resource.setCompatibleFlinkVersion(BuiltinResourceNames.FLINK_LINE);
        resource.setStorageUri(storageUri);
        // An administrator may intentionally replace a built-in object from
        // Platform Settings. Keep its synchronized checksum when the object is
        // present; bootstrap only restores the packaged checksum if the object
        // itself had to be provisioned again.
        if (!existingObject) {
            resource.setChecksum(checksum);
        } else if (!StringUtils.hasText(resource.getChecksum())) {
            resource.setChecksum(calculateObjectChecksum(client, spec.objectKey()));
        }
        resource.setStatus(ResourceStatus.ACTIVE.value());
        resource.setPurpose(spec.purpose());
        resource.setLoadTarget(spec.loadTarget().name());
        resource.setPluginDirectory(null);

        if (resource.getId() == null) {
            flinkJarResourceService.save(resource);
            log.info("Built-in Flink JAR resource created: {}:{}", spec.resourceName(), spec.resourceVersion());
        } else {
            flinkJarResourceService.updateById(resource);
        }
    }

    private boolean objectExists(MinioClient client, String objectKey) {
        try {
            client.statObject(StatObjectArgs.builder()
                    .bucket(artifactProperties.s3().bucket())
                    .object(objectKey)
                    .build());
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private void uploadJar(MinioClient client, BuiltinJarSpec spec) {
        try {
            RayflowArtifactProperties.S3 s3 = artifactProperties.s3();
            try (JarInput jar = openJar(spec); InputStream inputStream = jar.inputStream()) {
                client.putObject(PutObjectArgs.builder()
                        .bucket(s3.bucket())
                        .object(spec.objectKey())
                        .stream(inputStream, jar.contentLength(), -1)
                        .contentType("application/java-archive")
                        .build());
            }
            log.info("Built-in Flink JAR uploaded: s3://{}/{}", s3.bucket(), spec.objectKey());
        } catch (Exception e) {
            throw new IllegalStateException("Failed to upload built-in Flink JAR to Artifact Bucket: " + spec.resourceName(), e);
        }
    }

    private String calculateObjectChecksum(MinioClient client, String objectKey) {
        try (InputStream object = client.getObject(GetObjectArgs.builder()
                .bucket(artifactProperties.s3().bucket())
                .object(objectKey)
                .build())) {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            try (DigestInputStream input = new DigestInputStream(object, digest)) {
                input.transferTo(java.io.OutputStream.nullOutputStream());
            }
            return "sha256:" + HexFormat.of().formatHex(digest.digest());
        } catch (Exception e) {
            throw new IllegalStateException("Failed to calculate existing system JAR checksum: " + objectKey, e);
        }
    }

    private String calculateChecksum(BuiltinJarSpec spec) {
        try (JarInput jar = openJar(spec)) {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            try (DigestInputStream input = new DigestInputStream(jar.inputStream(), digest)) {
                input.transferTo(java.io.OutputStream.nullOutputStream());
            }
            String checksum = HexFormat.of().formatHex(digest.digest());
            if (StringUtils.hasText(spec.checksum()) && !spec.checksum().equalsIgnoreCase(checksum)) {
                throw new IllegalStateException("Built-in Flink JAR checksum mismatch: " + spec.resourceName());
            }
            return "sha256:" + checksum;
        } catch (Exception e) {
            throw new IllegalStateException("Failed to calculate built-in Flink JAR checksum: " + spec.resourceName(), e);
        }
    }

    private JarInput openJar(BuiltinJarSpec spec) throws Exception {
        ClassPathResource jar = new ClassPathResource(spec.classpath());
        if (!jar.exists()) {
            throw new IllegalStateException("Built-in Flink JAR does not exist: " + spec.classpath());
        }
        return new JarInput(jar.getInputStream(), jar.contentLength());
    }

    private MinioClient connectArtifactStorage() {
        RayflowArtifactProperties.S3 s3 = artifactProperties.s3();
        MinioClient client = MinioClient.builder()
                .endpoint(s3.endpoint())
                .credentials(s3.accessKey(), s3.secretKey())
                .region(s3.region())
                .build();
        Exception lastError = null;
        for (int attempt = 1; attempt <= STORAGE_CONNECT_ATTEMPTS; attempt++) {
            try {
                client.bucketExists(BucketExistsArgs.builder().bucket(s3.bucket()).build());
                return client;
            } catch (Exception exception) {
                lastError = exception;
                if (attempt == 1 || attempt % 5 == 0) {
                    log.warn("Waiting for Artifact S3 before system JAR initialization: attempt={}/{}",
                            attempt, STORAGE_CONNECT_ATTEMPTS);
                }
                try {
                    Thread.sleep(STORAGE_CONNECT_RETRY_DELAY_MS);
                } catch (InterruptedException interrupted) {
                    Thread.currentThread().interrupt();
                    throw new IllegalStateException("Interrupted while waiting for Artifact S3", interrupted);
                }
            }
        }
        throw new IllegalStateException("Artifact S3 is unavailable after startup retries", lastError);
    }

    private void ensureBucket(MinioClient client, String bucket) {
        if (!StringUtils.hasText(bucket)) {
            return;
        }
        try {
            if (!client.bucketExists(BucketExistsArgs.builder().bucket(bucket).build())) {
                client.makeBucket(MakeBucketArgs.builder().bucket(bucket).build());
                log.info("Built-in S3 bucket created: {}", bucket);
            }
        } catch (Exception exception) {
            throw new IllegalStateException("Failed to initialize S3 bucket: " + bucket, exception);
        }
    }

    private record BuiltinJarSpec(
            String resourceName,
            String resourceVersion,
            String objectKey,
            FlinkJarLoadTarget loadTarget,
            String purpose,
            String checksum,
            String legacyVersion,
            String classpath) {
    }

    private record JarInput(InputStream inputStream, long contentLength) implements AutoCloseable {
        @Override
        public void close() throws Exception {
            inputStream.close();
        }
    }
}
