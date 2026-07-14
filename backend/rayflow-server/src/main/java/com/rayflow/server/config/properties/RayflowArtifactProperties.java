package com.rayflow.server.config.properties;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "rayflow.artifact")
public record RayflowArtifactProperties(S3 s3) {
    public record S3(
            String endpoint,
            String k8sEndpoint,
            String accessKey,
            String secretKey,
            String bucket,
            String lakeBucket,
            String region,
            boolean pathStyle
    ) {
    }
}
