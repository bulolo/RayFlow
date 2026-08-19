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
import java.nio.file.Files;
import java.nio.file.Path;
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
    private static final String DEFAULT_MANAGED_LIB_ROOT = "/opt/rayflow/flink-lib";
    private static final int STORAGE_CONNECT_ATTEMPTS = 30;
    private static final long STORAGE_CONNECT_RETRY_DELAY_MS = 2000L;
    private static final BuiltinJarSpec FLINK_WORD_COUNT_JAR = new BuiltinJarSpec(
            BuiltinResourceNames.FLINK_WORD_COUNT_JAR_RESOURCE,
            BuiltinResourceNames.FLINK_WORD_COUNT_JAR_VERSION,
            BuiltinResourceNames.FLINK_WORD_COUNT_JAR_OBJECT_KEY,
            FlinkJarLoadTarget.USER_LIB,
            "6e05f6c61960f9738fc292667ca6fe87e94d507d85154869b72376bf0c731eb7",
            null,
            "bootstrap/artifacts/" + BuiltinResourceNames.FLINK_WORD_COUNT_JAR_FILENAME);
    private static final BuiltinJarSpec[] BUILTIN_JARS = {
            managedJar(
                    BuiltinResourceNames.PAIMON_FLINK_JAR_RESOURCE,
                    BuiltinResourceNames.PAIMON_FLINK_JAR_VERSION,
                    BuiltinResourceNames.PAIMON_FLINK_JAR_FILENAME,
                    FlinkJarLoadTarget.FLINK_LIB),
            managedJar(
                    BuiltinResourceNames.PAIMON_S3_JAR_RESOURCE,
                    BuiltinResourceNames.PAIMON_S3_JAR_VERSION,
                    BuiltinResourceNames.PAIMON_S3_JAR_FILENAME,
                    FlinkJarLoadTarget.FLINK_LIB),
            managedJar(
                    BuiltinResourceNames.PAIMON_ACTION_JAR_RESOURCE,
                    BuiltinResourceNames.PAIMON_ACTION_JAR_VERSION,
                    BuiltinResourceNames.PAIMON_ACTION_JAR_FILENAME,
                    FlinkJarLoadTarget.USER_LIB),
            managedJar(
                    BuiltinResourceNames.PAIMON_FLINK_CDC_JAR_RESOURCE,
                    BuiltinResourceNames.PAIMON_FLINK_CDC_JAR_VERSION,
                    BuiltinResourceNames.PAIMON_FLINK_CDC_JAR_FILENAME,
                    FlinkJarLoadTarget.FLINK_LIB),
            managedVersionedJar(BuiltinResourceNames.MYSQL_CDC_JAR_RESOURCE,
                    BuiltinResourceNames.FLINK_CDC_JAR_VERSION, FlinkJarLoadTarget.FLINK_LIB),
            managedVersionedJar(BuiltinResourceNames.POSTGRES_CDC_JAR_RESOURCE,
                    BuiltinResourceNames.FLINK_CDC_JAR_VERSION, FlinkJarLoadTarget.FLINK_LIB),
            managedVersionedJar(BuiltinResourceNames.MONGODB_CDC_JAR_RESOURCE,
                    BuiltinResourceNames.FLINK_CDC_JAR_VERSION, FlinkJarLoadTarget.FLINK_LIB),
            managedVersionedJar(BuiltinResourceNames.SQLSERVER_CDC_JAR_RESOURCE,
                    BuiltinResourceNames.FLINK_CDC_JAR_VERSION, FlinkJarLoadTarget.FLINK_LIB),
            managedVersionedJar(BuiltinResourceNames.KAFKA_CONNECTOR_JAR_RESOURCE,
                    BuiltinResourceNames.KAFKA_CONNECTOR_JAR_VERSION, FlinkJarLoadTarget.FLINK_LIB),
            managedVersionedJar(BuiltinResourceNames.MYSQL_DRIVER_JAR_RESOURCE,
                    BuiltinResourceNames.MYSQL_DRIVER_JAR_VERSION, FlinkJarLoadTarget.FLINK_LIB),
            managedVersionedJar(BuiltinResourceNames.FLINK_HADOOP_JAR_RESOURCE,
                    BuiltinResourceNames.FLINK_HADOOP_JAR_VERSION, FlinkJarLoadTarget.FLINK_LIB),
            FLINK_WORD_COUNT_JAR
    };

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
        String storageUri = "s3://" + artifactProperties.s3().bucket() + "/" + spec.objectKey();
        boolean existingObject = objectExists(client, spec.objectKey());
        if (resource != null
                && ResourceStatus.ACTIVE.value().equals(resource.getStatus())
                && storageUri.equals(resource.getStorageUri())
                && BuiltinResourceNames.FLINK_LINE.equals(resource.getCompatibleFlinkVersion())
                && spec.loadTarget().name().equals(resource.getLoadTarget())
                && !StringUtils.hasText(resource.getPluginDirectory())
                && StringUtils.hasText(resource.getChecksum())
                && existingObject) {
            return;
        }

        if (!existingObject) {
            uploadJar(client, spec);
        }
        if (resource == null) {
            resource = new FlinkJarResource();
            resource.setResourceName(spec.resourceName());
            resource.setResourceVersion(spec.resourceVersion());
        }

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
        if (spec.managedPath() != null) {
            Path jarPath = managedLibRoot().resolve(spec.managedPath()).normalize();
            if (!jarPath.startsWith(managedLibRoot()) || !Files.isRegularFile(jarPath)) {
                throw new IllegalStateException("Managed Flink JAR does not exist: " + jarPath);
            }
            return new JarInput(Files.newInputStream(jarPath), Files.size(jarPath));
        }
        ClassPathResource jar = new ClassPathResource(spec.classpath());
        if (!jar.exists()) {
            throw new IllegalStateException("Built-in Flink JAR does not exist: " + spec.classpath());
        }
        return new JarInput(jar.getInputStream(), jar.contentLength());
    }

    private Path managedLibRoot() {
        String configured = System.getenv("RAYFLOW_SYSTEM_FLINK_LIB_DIR");
        return Path.of(StringUtils.hasText(configured) ? configured.trim() : DEFAULT_MANAGED_LIB_ROOT)
                .toAbsolutePath()
                .normalize();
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
            String checksum,
            String managedPath,
            String classpath) {
    }

    private static BuiltinJarSpec managedVersionedJar(
            String resourceName, String resourceVersion, FlinkJarLoadTarget loadTarget) {
        return managedJar(
                resourceName,
                resourceVersion,
                BuiltinResourceNames.versionedJarFilename(resourceName, resourceVersion),
                loadTarget);
    }

    private static BuiltinJarSpec managedJar(
            String resourceName, String resourceVersion, String filename, FlinkJarLoadTarget loadTarget) {
        return new BuiltinJarSpec(
                resourceName,
                resourceVersion,
                BuiltinResourceNames.systemJarObjectKey(filename),
                loadTarget,
                null,
                managedPathFor(filename),
                null);
    }

    private static String managedPathFor(String filename) {
        return "rayflow/" + filename;
    }

    private record JarInput(InputStream inputStream, long contentLength) implements AutoCloseable {
        @Override
        public void close() throws Exception {
            inputStream.close();
        }
    }
}
