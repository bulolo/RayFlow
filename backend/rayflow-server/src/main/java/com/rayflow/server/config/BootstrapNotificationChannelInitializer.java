package com.rayflow.server.config;

import com.rayflow.server.model.entity.NotificationChannel;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.service.NotificationChannelService;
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

    private static final String DEFAULT_TENANT_SLUG = "default";
    private static final String DEFAULT_CHANNEL_NAME = "站内通知";
    private static final String IN_APP_CHANNEL_TYPE = "inapp";
    private static final String EMPTY_CONFIG_JSON = "{}";

    private final TenantService tenantService;
    private final NotificationChannelService notificationChannelService;

    @Override
    public void run(ApplicationArguments args) {
        Tenant defaultTenant = tenantService.lambdaQuery()
                .eq(Tenant::getTenantSlug, DEFAULT_TENANT_SLUG)
                .last("LIMIT 1")
                .one();
        if (defaultTenant == null) {
            log.warn("Default tenant does not exist; skip built-in notification channel initialization.");
            return;
        }

        NotificationChannel channel = notificationChannelService.lambdaQuery()
                .eq(NotificationChannel::getTenantId, defaultTenant.getId())
                .eq(NotificationChannel::getName, DEFAULT_CHANNEL_NAME)
                .last("LIMIT 1")
                .one();
        if (channel == null) {
            channel = new NotificationChannel();
            channel.setTenantId(defaultTenant.getId());
            channel.setName(DEFAULT_CHANNEL_NAME);
        }

        channel.setType(IN_APP_CHANNEL_TYPE);
        channel.setConfigJson(EMPTY_CONFIG_JSON);
        channel.setEnabled(1);

        if (channel.getId() == null) {
            notificationChannelService.save(channel);
            log.info("Built-in notification channel created: {}", DEFAULT_CHANNEL_NAME);
        } else {
            notificationChannelService.updateById(channel);
        }
    }
}
