package com.rayflow.server.config.properties;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "rayflow.preview")
public record RayflowPreviewProperties(
        String callbackBaseUrl,
        long waitTimeoutMs
) {
}
