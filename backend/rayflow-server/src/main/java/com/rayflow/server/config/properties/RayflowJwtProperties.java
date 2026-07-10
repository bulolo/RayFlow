package com.rayflow.server.config.properties;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "rayflow.jwt")
public record RayflowJwtProperties(
        String secret,
        long expiration
) {
}
