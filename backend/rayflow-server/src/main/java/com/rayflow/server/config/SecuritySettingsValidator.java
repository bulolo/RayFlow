package com.rayflow.server.config;

import com.rayflow.server.config.properties.RayflowArtifactProperties;
import com.rayflow.server.config.properties.RayflowDefaultTenantProperties;
import com.rayflow.server.config.properties.RayflowJwtProperties;
import com.rayflow.server.config.properties.RayflowCoreProperties;
import com.rayflow.server.config.properties.RayflowSecurityProperties;
import com.rayflow.server.config.properties.RayflowSuperAdminProperties;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

import jakarta.annotation.PostConstruct;
import lombok.RequiredArgsConstructor;

import java.util.Arrays;

/**
 * Fails fast on missing production security settings.
 */
@Component
@RequiredArgsConstructor
public class SecuritySettingsValidator {

    private final Environment environment;
    private final RayflowCoreProperties coreProperties;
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
        if ("enterprise".equalsIgnoreCase(coreProperties.edition())
                && (coreProperties.licenseKey() == null || coreProperties.licenseKey().isBlank())) {
            throw new IllegalStateException("RAYFLOW_LICENSE_KEY is required when RAYFLOW_EDITION=enterprise.");
        }
        if (!Arrays.asList("local", "development", "staging", "production", "test")
                .contains(coreProperties.environment())) {
            throw new IllegalStateException("RAYFLOW_ENVIRONMENT has an unsupported value.");
        }
        if (isProd()) {
            String databasePassword = environment.getProperty("spring.datasource.password", "");
            validateProductionSecret("RAYFLOW_JWT_SECRET", jwtSecret);
            validateProductionSecret("RAYFLOW_SECRET_ENCRYPTION_KEY", encryptionKey);
            validateProductionSecret("RAYFLOW_DB_PASSWORD", databasePassword);
            validateProductionSecret("RAYFLOW_SUPER_ADMIN_PASSWORD", superAdminProperties.password());
            validateProductionSecret("RAYFLOW_DEFAULT_TENANT_ADMIN_PASSWORD", defaultTenantProperties.admin().password());
            validateProductionSecret("RAYFLOW_ARTIFACT_S3_ACCESS_KEY", artifactProperties.s3().accessKey());
            validateProductionSecret("RAYFLOW_ARTIFACT_S3_SECRET_KEY", artifactProperties.s3().secretKey());
            if (jwtSecret.equals(encryptionKey)) {
                throw new IllegalStateException("RAYFLOW_SECRET_ENCRYPTION_KEY must differ from RAYFLOW_JWT_SECRET in production.");
            }
        }
    }

    private boolean isProd() {
        return Arrays.asList(environment.getActiveProfiles()).contains("prod");
    }

    private void validateProductionSecret(String name, String value) {
        if (value == null || value.isBlank()) {
            throw new IllegalStateException(name + " must be configured for production.");
        }
    }
}
