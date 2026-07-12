package com.rayflow.server.config;

import com.rayflow.server.model.constants.BuiltinResourceNames;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.service.BuiltinPaimonCatalogProvisioner;
import com.rayflow.server.service.TenantService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

@Slf4j
@Component
@Order(37)
@RequiredArgsConstructor
public class BootstrapPaimonCatalogInitializer implements ApplicationRunner {

    private static final String DEFAULT_TENANT_SLUG = BuiltinResourceNames.DEFAULT_TENANT_SLUG;

    private final TenantService tenantService;
    private final BuiltinPaimonCatalogProvisioner builtinPaimonCatalogProvisioner;

    @Override
    public void run(ApplicationArguments args) {
        Tenant defaultTenant = tenantService.lambdaQuery()
                .eq(Tenant::getTenantSlug, DEFAULT_TENANT_SLUG)
                .last("LIMIT 1")
                .one();
        if (defaultTenant == null) {
            log.warn("Default tenant does not exist; skip built-in Paimon catalog initialization.");
            return;
        }

        builtinPaimonCatalogProvisioner.provision(defaultTenant);
        log.info("Built-in Paimon catalog ensured for tenant: {}", defaultTenant.getTenantSlug());
    }
}
