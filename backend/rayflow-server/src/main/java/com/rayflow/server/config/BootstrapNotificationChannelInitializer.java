package com.rayflow.server.config;

import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.service.BuiltinNotificationChannelProvisioner;
import com.rayflow.server.service.TenantService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

@Slf4j
@Component
@Order(36)
@RequiredArgsConstructor
public class BootstrapNotificationChannelInitializer implements ApplicationRunner {

    private final TenantService tenantService;
    private final BuiltinNotificationChannelProvisioner builtinNotificationChannelProvisioner;

    @Override
    public void run(ApplicationArguments args) {
        var tenants = tenantService.lambdaQuery()
                .eq(Tenant::getStatus, "ACTIVE")
                .list();
        if (tenants.isEmpty()) {
            log.warn("No active tenant found; skip built-in notification channel initialization.");
            return;
        }

        for (Tenant tenant : tenants) {
            builtinNotificationChannelProvisioner.provision(tenant.getId());
        }
        log.info("Built-in notification channel ensured for {} active tenants", tenants.size());
    }
}
