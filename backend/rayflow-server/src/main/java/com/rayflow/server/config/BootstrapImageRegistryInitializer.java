package com.rayflow.server.config;

import com.rayflow.server.model.constants.BuiltinResourceNames;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.service.BuiltinImageRegistryProvisioner;
import com.rayflow.server.service.TenantService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

@Slf4j
@Component
@Order(38)
@RequiredArgsConstructor
public class BootstrapImageRegistryInitializer implements ApplicationRunner {

    private final TenantService tenantService;
    private final BuiltinImageRegistryProvisioner builtinImageRegistryProvisioner;

    @Override
    public void run(ApplicationArguments args) {
        Tenant defaultTenant = tenantService.lambdaQuery()
                .eq(Tenant::getTenantSlug, BuiltinResourceNames.DEFAULT_TENANT_SLUG)
                .last("LIMIT 1")
                .one();
        if (defaultTenant == null) {
            log.warn("Default tenant does not exist; skip built-in image registry initialization.");
            return;
        }

        builtinImageRegistryProvisioner.provision(defaultTenant.getId());
        log.info("Built-in image registry ensured for tenant: {}", defaultTenant.getTenantSlug());
    }
}
