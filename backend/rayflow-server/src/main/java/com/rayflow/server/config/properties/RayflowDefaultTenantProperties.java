package com.rayflow.server.config.properties;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "rayflow.default-tenant")
public record RayflowDefaultTenantProperties(Admin admin) {
    public record Admin(
            String username,
            String password
    ) {
    }
}
