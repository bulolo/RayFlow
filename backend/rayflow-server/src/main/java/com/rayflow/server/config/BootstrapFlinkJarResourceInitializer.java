package com.rayflow.server.config;

import com.rayflow.server.config.properties.RayflowArtifactProperties;
import com.rayflow.server.model.constants.BuiltinResourceNames;
import com.rayflow.server.model.entity.FlinkJarResource;
import com.rayflow.server.model.enums.ResourceStatus;
import com.rayflow.server.service.FlinkJarResourceService;
import io.minio.BucketExistsArgs;
import io.minio.MakeBucketArgs;
import io.minio.MinioClient;
import io.minio.PutObjectArgs;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

import java.io.InputStream;

@Slf4j
@Component
@Order(35)
@RequiredArgsConstructor
public class BootstrapFlinkJarResourceInitializer implements ApplicationRunner {

    private static final String PLATFORM_SCOPE = "PLATFORM";
    private static final BuiltinJarSpec PAIMON_ACTION_JAR = new BuiltinJarSpec(
            BuiltinResourceNames.PAIMON_ACTION_JAR_RESOURCE,
            BuiltinResourceNames.PAIMON_ACTION_JAR_VERSION,
            BuiltinResourceNames.PAIMON_ACTION_JAR_OBJECT_KEY,
            "c80d35e66e385043a275e1f8f6901f2f29296ba5d639fd5dbfee9a57b9210dc9",
            "bootstrap/artifacts/" + BuiltinResourceNames.PAIMON_ACTION_JAR_FILENAME);
    private static final BuiltinJarSpec FLINK_WORD_COUNT_JAR = new BuiltinJarSpec(
            BuiltinResourceNames.FLINK_WORD_COUNT_JAR_RESOURCE,
            BuiltinResourceNames.FLINK_WORD_COUNT_JAR_VERSION,
            BuiltinResourceNames.FLINK_WORD_COUNT_JAR_OBJECT_KEY,
            "6e05f6c61960f9738fc292667ca6fe87e94d507d85154869b72376bf0c731eb7",
            "bootstrap/artifacts/" + BuiltinResourceNames.FLINK_WORD_COUNT_JAR_FILENAME);
    private static final BuiltinJarSpec[] BUILTIN_JARS = {
            PAIMON_ACTION_JAR,
            FLINK_WORD_COUNT_JAR
    };

    private final FlinkJarResourceService flinkJarResourceService;
    private final RayflowArtifactProperties artifactProperties;

    @Override
    public void run(ApplicationArguments args) {
        for (BuiltinJarSpec spec : BUILTIN_JARS) {
            ensureBuiltinJar(spec);
        }
    }

    private void ensureBuiltinJar(BuiltinJarSpec spec) {
        uploadJar(spec);
        FlinkJarResource resource = flinkJarResourceService.lambdaQuery()
                .eq(FlinkJarResource::getResourceScope, PLATFORM_SCOPE)
                .eq(FlinkJarResource::getResourceName, spec.resourceName())
                .eq(FlinkJarResource::getResourceVersion, spec.resourceVersion())
                .last("LIMIT 1")
                .one();
        if (resource == null) {
            resource = new FlinkJarResource();
            resource.setResourceName(spec.resourceName());
            resource.setResourceVersion(spec.resourceVersion());
        }

        resource.setResourceScope(PLATFORM_SCOPE);
        resource.setTenantId(null);
        resource.setCompatibleFlinkVersion("2.x");
        resource.setStorageUri("s3://" + artifactProperties.s3().bucket() + "/" + spec.objectKey());
        resource.setChecksum(spec.checksum());
        resource.setStatus(ResourceStatus.ACTIVE.value());

        if (resource.getId() == null) {
            flinkJarResourceService.save(resource);
            log.info("Built-in Flink JAR resource created: {}:{}", spec.resourceName(), spec.resourceVersion());
        } else {
            flinkJarResourceService.updateById(resource);
        }
    }

    private void uploadJar(BuiltinJarSpec spec) {
        try {
            RayflowArtifactProperties.S3 s3 = artifactProperties.s3();
            ClassPathResource jar = new ClassPathResource(spec.classpath());
            if (!jar.exists()) {
                throw new IllegalStateException("Built-in Flink JAR does not exist: " + spec.classpath());
            }

            MinioClient client = MinioClient.builder()
                    .endpoint(s3.endpoint())
                    .credentials(s3.accessKey(), s3.secretKey())
                    .region(s3.region())
                    .build();
            boolean bucketExists = client.bucketExists(BucketExistsArgs.builder().bucket(s3.bucket()).build());
            if (!bucketExists) {
                client.makeBucket(MakeBucketArgs.builder().bucket(s3.bucket()).build());
            }

            try (InputStream inputStream = jar.getInputStream()) {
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

    private record BuiltinJarSpec(
            String resourceName,
            String resourceVersion,
            String objectKey,
            String checksum,
            String classpath) {
    }
}
