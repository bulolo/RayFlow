package com.rayflow.server.config.properties;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "rayflow.paimon")
public record RayflowPaimonProperties(Browser browser) {
    public record Browser(
            long cacheTtlMs,
            long operationTimeoutMs
    ) {
    }
}
