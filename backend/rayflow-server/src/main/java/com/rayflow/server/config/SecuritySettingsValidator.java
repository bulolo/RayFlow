package com.rayflow.server.config;

import com.rayflow.server.config.properties.RayflowArtifactProperties;
import com.rayflow.server.config.properties.RayflowDefaultTenantProperties;
import com.rayflow.server.config.properties.RayflowJwtProperties;
import com.rayflow.server.config.properties.RayflowSecurityProperties;
import com.rayflow.server.config.properties.RayflowSuperAdminProperties;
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
    private final RayflowJwtProperties jwtProperties;
    private final RayflowSecurityProperties securityProperties;
    private final RayflowSuperAdminProperties superAdminProperties;
    private final RayflowDefaultTenantProperties defaultTenantProperties;
    private final RayflowArtifactProperties artifactProperties;

    @PostConstruct
    public void validate() {
        String jwtSecret = jwtProperties.secret();
        String encryptionKey = securityProperties.encryptionKey();
        if (jwtSecret == null || jwtSecret.length() < 32) {
            throw new IllegalStateException("RAYFLOW_JWT_SECRET must be at least 32 characters.");
        }
        if (isProd()) {
            String databasePassword = environment.getProperty("spring.datasource.password", "");
            validateProductionSecret("RAYFLOW_JWT_SECRET", jwtSecret, "change-this-to-a-random-secret-at-least-32-bytes");
            validateProductionSecret("RAYFLOW_SECRET_ENCRYPTION_KEY", encryptionKey, "change-this-to-a-random-secret-encryption-key");
            validateProductionSecret("RAYFLOW_DB_PASSWORD", databasePassword, "rayflow123");
            validateProductionSecret("RAYFLOW_SUPER_ADMIN_PASSWORD", superAdminProperties.password(), "superadmin123");
            validateProductionSecret("RAYFLOW_DEFAULT_TENANT_ADMIN_PASSWORD", defaultTenantProperties.admin().password(), "admin123");
            validateProductionSecret("RAYFLOW_ARTIFACT_S3_ACCESS_KEY", artifactProperties.s3().accessKey(), "rustfsadmin");
            validateProductionSecret("RAYFLOW_ARTIFACT_S3_SECRET_KEY", artifactProperties.s3().secretKey(), "rustfsadmin");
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
