package com.rayflow.server.config.properties;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "rayflow.image-publish")
public record RayflowImagePublishProperties(
        String proxy,
        String buildkitImage,
        long timeoutSeconds
) {
}
