package com.rayflow.server.config.properties;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "rayflow.starrocks")
public record RayflowStarRocksProperties(Browser browser) {
    public record Browser(
            long cacheTtlMs
    ) {
    }
}
