package com.rayflow.server.config.properties;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "rayflow")
public record RayflowCoreProperties(
        String timezone,
        String edition,
        String licenseKey,
        String environment,
        Pulse pulse) {

    public record Pulse(String heartbeatUrl, long heartbeatIntervalSeconds, long heartbeatTimeoutSeconds) {
    }
}
