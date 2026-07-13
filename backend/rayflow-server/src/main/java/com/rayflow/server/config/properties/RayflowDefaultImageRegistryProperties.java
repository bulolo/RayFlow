package com.rayflow.server.config.properties;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "rayflow.default-tenant.image-registry")
public record RayflowDefaultImageRegistryProperties(
        String registryUrl,
        String namespaceName,
        String username,
        String password,
        boolean enabled
) {
}
