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

    @Value("${rayflow.security.encryption-key:}")
    private String encryptionKey;

    @Value("${spring.datasource.password:}")
    private String databasePassword;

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
            throw new IllegalStateException("RAYFLOW_JWT_SECRET must be at least 32 characters.");
        }
        if (isProd()) {
            validateProductionSecret("RAYFLOW_JWT_SECRET", jwtSecret, "change-this-to-a-random-secret-at-least-32-bytes");
            validateProductionSecret("RAYFLOW_SECRET_ENCRYPTION_KEY", encryptionKey, "change-this-to-a-random-secret-encryption-key");
            validateProductionSecret("RAYFLOW_DB_PASSWORD", databasePassword, "rayflow123");
            validateProductionSecret("RAYFLOW_SUPER_ADMIN_PASSWORD", superAdminPassword, "superadmin123");
            validateProductionSecret("RAYFLOW_DEFAULT_TENANT_ADMIN_PASSWORD", defaultTenantAdminPassword, "admin123");
            validateProductionSecret("RAYFLOW_ARTIFACT_S3_ACCESS_KEY", artifactS3AccessKey, "rustfsadmin");
            validateProductionSecret("RAYFLOW_ARTIFACT_S3_SECRET_KEY", artifactS3SecretKey, "rustfsadmin");
            if (jwtSecret.equals(encryptionKey)) {
                throw new IllegalStateException("RAYFLOW_SECRET_ENCRYPTION_KEY must differ from RAYFLOW_JWT_SECRET in production.");
            }
        }
    }

    private boolean isProd() {
        return Arrays.asList(environment.getActiveProfiles()).contains("prod");
    }

    private void validateProductionSecret(String name, String value, String unsafeDefault) {
        if (value == null || value.isBlank() || unsafeDefault.equals(value)) {
            throw new IllegalStateException(name + " must be changed for production.");
        }
    }
}
