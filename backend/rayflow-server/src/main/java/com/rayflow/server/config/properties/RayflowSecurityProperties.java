package com.rayflow.server.config.properties;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "rayflow.security")
public record RayflowSecurityProperties(String encryptionKey) {
}
