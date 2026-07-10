package com.rayflow.server.config.properties;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "rayflow.super-admin")
public record RayflowSuperAdminProperties(
        String username,
        String password
) {
}
