package com.rayflow.server.service;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.util.UUID;

@Service
public class InstallationIdentityService {

    private final String installationId;

    public InstallationIdentityService(JdbcTemplate jdbcTemplate) {
        this.installationId = jdbcTemplate.queryForObject(
                "SELECT installation_id FROM rf_system_meta WHERE id = 1",
                String.class);
        if (installationId == null || installationId.isBlank()) {
            throw new IllegalStateException("RayFlow installation_id is missing");
        }
        UUID parsedInstallationId = UUID.fromString(installationId);
        if (parsedInstallationId.version() != 4 || !parsedInstallationId.toString().equals(installationId)) {
            throw new IllegalStateException("RayFlow installation_id must be a canonical UUID v4");
        }
    }

    public String getInstallationId() {
        return installationId;
    }
}
