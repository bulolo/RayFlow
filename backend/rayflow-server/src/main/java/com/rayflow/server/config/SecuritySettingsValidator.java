package com.rayflow.server.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

import jakarta.annotation.PostConstruct;
import lombok.RequiredArgsConstructor;

import java.util.Arrays;

/**
 * Fails fast on unsafe production security settings.
 */
@Component
@RequiredArgsConstructor
public class SecuritySettingsValidator {

    private final Environment environment;

    @Value("${rayflow.jwt.secret}")
    private String jwtSecret;

    @Value("${rayflow.preview.callback-token:}")
    private String previewCallbackToken;

    @Value("${rayflow.super-admin.password:}")
    private String superAdminPassword;

    @Value("${rayflow.default-tenant.admin.password:}")
    private String defaultTenantAdminPassword;

    @Value("${rayflow.artifact.s3.access-key:}")
    private String artifactS3AccessKey;

    @Value("${rayflow.artifact.s3.secret-key:}")
    private String artifactS3SecretKey;

    @PostConstruct
    public void validate() {
        if (jwtSecret == null || jwtSecret.length() < 32) {
            throw new IllegalStateException("JWT_SECRET must be at least 32 characters.");
        }
        if (isProd() && jwtSecret.toLowerCase().contains("change-this")) {
            throw new IllegalStateException("JWT_SECRET must be changed for production.");
        }
        if (isProd() && (previewCallbackToken == null
                || previewCallbackToken.isBlank()
                || "rayflow-preview-token".equals(previewCallbackToken))) {
            throw new IllegalStateException("RAYFLOW_PREVIEW_CALLBACK_TOKEN must be set to a strong value for production.");
        }
        if (isProd() && "change-me-before-start".equals(superAdminPassword)) {
            throw new IllegalStateException("RAYFLOW_SUPER_ADMIN_PASSWORD must be changed for production.");
        }
        if (isProd() && "change-me-before-start".equals(defaultTenantAdminPassword)) {
            throw new IllegalStateException("RAYFLOW_DEFAULT_TENANT_ADMIN_PASSWORD must be changed for production.");
        }
        if (isProd() && "rustfsadmin".equals(artifactS3AccessKey)) {
            throw new IllegalStateException("RAYFLOW_ARTIFACT_S3_ACCESS_KEY must be changed for production.");
        }
        if (isProd() && "rustfsadmin".equals(artifactS3SecretKey)) {
            throw new IllegalStateException("RAYFLOW_ARTIFACT_S3_SECRET_KEY must be changed for production.");
        }
    }

    private boolean isProd() {
        return Arrays.asList(environment.getActiveProfiles()).contains("prod");
    }
}
