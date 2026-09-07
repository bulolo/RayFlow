package com.rayflow.server.config.properties;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "rayflow.learning.shell")
public record RayflowLearningShellProperties(
        boolean enabled,
        String host,
        Integer port,
        String username,
        String password) {
}
