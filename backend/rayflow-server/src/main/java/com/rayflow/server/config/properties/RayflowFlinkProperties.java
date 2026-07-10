package com.rayflow.server.config.properties;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "rayflow.flink")
public record RayflowFlinkProperties(
        int defaultParallelism,
        String savepointDir,
        int restConnectTimeoutMs,
        int restReadTimeoutMs,
        int restSubmitReadTimeoutMs,
        String sqlRunnerJar,
        Watcher watcher,
        K8sCleanup k8sCleanup,
        BuiltinRuntime builtinRuntime
) {
    public record Watcher(
            int intervalSeconds
    ) {
    }

    public record K8sCleanup(
            long finishedRetentionSeconds,
            long failedRetentionSeconds,
            long canceledRetentionSeconds,
            long initialDelayMs,
            long scanIntervalMs
    ) {
    }

    public record BuiltinRuntime(
            String name,
            String address,
            String gatewayAddress,
            String version,
            String image
    ) {
    }
}
