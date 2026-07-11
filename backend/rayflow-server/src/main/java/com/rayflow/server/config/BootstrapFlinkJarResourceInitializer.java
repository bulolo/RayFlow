package com.rayflow.server.config;

import com.rayflow.server.config.properties.RayflowArtifactProperties;
import com.rayflow.server.model.entity.FlinkJarResource;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.enums.ResourceStatus;
import com.rayflow.server.service.FlinkJarResourceService;
import com.rayflow.server.service.TenantService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

@Slf4j
@Component
@Order(35)
@RequiredArgsConstructor
public class BootstrapFlinkJarResourceInitializer implements ApplicationRunner {

    private static final String DEFAULT_TENANT_SLUG = "default";
    private static final String PAIMON_ACTION_NAME = "paimon-flink-action";
    private static final String PAIMON_ACTION_VERSION = "1.4.2";
    private static final String PAIMON_ACTION_OBJECT_KEY = "flink-jars/default/paimon-flink-action/1.4.2/paimon-flink-action-1.4.2.jar";
    private static final String PAIMON_ACTION_CHECKSUM = "c80d35e66e385043a275e1f8f6901f2f29296ba5d639fd5dbfee9a57b9210dc9";

    private final TenantService tenantService;
    private final FlinkJarResourceService flinkJarResourceService;
    private final RayflowArtifactProperties artifactProperties;

    @Override
    public void run(ApplicationArguments args) {
        Tenant defaultTenant = tenantService.lambdaQuery()
                .eq(Tenant::getTenantSlug, DEFAULT_TENANT_SLUG)
                .last("LIMIT 1")
                .one();
        if (defaultTenant == null) {
            log.warn("Default tenant does not exist; skip built-in Flink JAR resource initialization.");
            return;
        }

        FlinkJarResource resource = flinkJarResourceService.lambdaQuery()
                .eq(FlinkJarResource::getTenantId, defaultTenant.getId())
                .eq(FlinkJarResource::getResourceName, PAIMON_ACTION_NAME)
                .eq(FlinkJarResource::getResourceVersion, PAIMON_ACTION_VERSION)
                .last("LIMIT 1")
                .one();
        if (resource == null) {
            resource = new FlinkJarResource();
            resource.setTenantId(defaultTenant.getId());
            resource.setResourceName(PAIMON_ACTION_NAME);
            resource.setResourceVersion(PAIMON_ACTION_VERSION);
        }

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
}
