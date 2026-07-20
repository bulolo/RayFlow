package com.rayflow.server.config.properties;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "rayflow.scheduler")
public record RayflowSchedulerProperties(String instanceId, long staleExecutionTimeoutMs) {
}
