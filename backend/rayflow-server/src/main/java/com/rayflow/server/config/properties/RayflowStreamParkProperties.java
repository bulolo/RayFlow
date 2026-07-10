package com.rayflow.server.config.properties;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "rayflow.streampark")
public record RayflowStreamParkProperties(
        String host,
        int port,
        String username,
        String password,
        String database
) {
}
