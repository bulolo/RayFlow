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
    private static final String PAIMON_ACTION_NAME = BuiltinResourceNames.PAIMON_ACTION_JAR_RESOURCE;
    private static final String PAIMON_ACTION_VERSION = BuiltinResourceNames.PAIMON_ACTION_JAR_VERSION;
    private static final String PAIMON_ACTION_OBJECT_KEY = BuiltinResourceNames.PAIMON_ACTION_JAR_OBJECT_KEY;
    private static final String PAIMON_ACTION_CHECKSUM = "c80d35e66e385043a275e1f8f6901f2f29296ba5d639fd5dbfee9a57b9210dc9";
    private static final String PAIMON_ACTION_CLASSPATH = "bootstrap/artifacts/" + BuiltinResourceNames.PAIMON_ACTION_JAR_FILENAME;

    private final FlinkJarResourceService flinkJarResourceService;
    private final RayflowArtifactProperties artifactProperties;

    @Override
    public void run(ApplicationArguments args) {
        uploadPaimonActionJar();

        FlinkJarResource resource = flinkJarResourceService.lambdaQuery()
                .eq(FlinkJarResource::getResourceScope, PLATFORM_SCOPE)
                .eq(FlinkJarResource::getResourceName, PAIMON_ACTION_NAME)
                .eq(FlinkJarResource::getResourceVersion, PAIMON_ACTION_VERSION)
                .last("LIMIT 1")
                .one();
        if (resource == null) {
            resource = new FlinkJarResource();
            resource.setResourceName(PAIMON_ACTION_NAME);
            resource.setResourceVersion(PAIMON_ACTION_VERSION);
        }

        resource.setResourceScope(PLATFORM_SCOPE);
        resource.setTenantId(null);
        resource.setCompatibleFlinkVersion("2.x");
        resource.setStorageUri("s3://" + artifactProperties.s3().bucket() + "/" + PAIMON_ACTION_OBJECT_KEY);
        resource.setChecksum(PAIMON_ACTION_CHECKSUM);
        resource.setStatus(ResourceStatus.ACTIVE.value());

        if (resource.getId() == null) {
            flinkJarResourceService.save(resource);
            log.info("Built-in Flink JAR resource created: {}:{}", PAIMON_ACTION_NAME, PAIMON_ACTION_VERSION);
        } else {
            flinkJarResourceService.updateById(resource);
        }
    }

    private void uploadPaimonActionJar() {
        try {
            RayflowArtifactProperties.S3 s3 = artifactProperties.s3();
            ClassPathResource actionJar = new ClassPathResource(PAIMON_ACTION_CLASSPATH);
            if (!actionJar.exists()) {
                throw new IllegalStateException("Built-in Paimon Action JAR does not exist: " + PAIMON_ACTION_CLASSPATH);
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

            try (InputStream inputStream = actionJar.getInputStream()) {
                client.putObject(PutObjectArgs.builder()
                        .bucket(s3.bucket())
                        .object(PAIMON_ACTION_OBJECT_KEY)
                        .stream(inputStream, actionJar.contentLength(), -1)
                        .contentType("application/java-archive")
                        .build());
            }
            log.info("Built-in Paimon Action JAR uploaded: s3://{}/{}", s3.bucket(), PAIMON_ACTION_OBJECT_KEY);
        } catch (Exception e) {
            throw new IllegalStateException("Failed to upload built-in Paimon Action JAR to Artifact Bucket", e);
        }
    }
}
