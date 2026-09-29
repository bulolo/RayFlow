package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.config.properties.RayflowCoreProperties;
import com.rayflow.server.security.SecretCipher;
import org.springframework.jdbc.core.JdbcTemplate;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class EditionServiceTest {

    private static final String INSTALLATION_ID = "3f1a4be5-8284-4b22-8099-ee2ab067e167";

    private InstallationIdentityService identity;
    private PulseAgentClient agent;
    private JdbcTemplate jdbcTemplate;
    private SecretCipher secretCipher;

    @BeforeEach
    void setUp() throws Exception {
        identity = mock(InstallationIdentityService.class);
        agent = mock(PulseAgentClient.class);
        jdbcTemplate = mock(JdbcTemplate.class);
        secretCipher = mock(SecretCipher.class);
        when(identity.getInstallationId()).thenReturn(INSTALLATION_ID);
        // Simulate a missing database license row so the configured key fallback is exercised.
        org.mockito.Mockito.doAnswer(invocation -> {
            org.springframework.jdbc.core.ResultSetExtractor<String> extractor = invocation.getArgument(1);
            return extractor.extractData(mock(java.sql.ResultSet.class));
        }).when(jdbcTemplate).query(org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.<org.springframework.jdbc.core.ResultSetExtractor<String>>any());
    }

    @Test
    void defaultsInvalidEditionToCommunity() {
        EditionService service = service("unknown", "token");
        assertEquals(EditionService.COMMUNITY, service.edition());
        assertFalse(service.isLicensed());
    }

    @Test
    void missingLicenseFallsBackToCommunity() {
        EditionService service = service("enterprise", "");
        assertFalse(service.isEnterprise());
        assertFalse(service.isLicensed());
        assertThrows(BusinessException.class, () -> service.requireFeature("platform_branding"));
    }

    @Test
    void acceptsAgentSnapshotAndFeatureKeys() throws Exception {
        when(agent.evaluate("rayflow", "enterprise", "token", INSTALLATION_ID, Duration.ofSeconds(10)))
                .thenReturn(new PulseAgentClient.LicenseSnapshot(
                        "enterprise",
                        true,
                        "RayFlow Test",
                        "enterprise",
                        Instant.now().plusSeconds(3600).toString(),
                        Map.of("platform_branding", true),
                        List.of("platform_branding"),
                        "hash",
                        "lic_test",
                        "",
                        "0.1.0"));

        EditionService service = service("enterprise", "token");
        assertTrue(service.isLicensed());
        assertTrue(service.hasFeature("platform_branding"));
        assertEquals("RayFlow Test", service.licenseInfo().customer());
    }

    @Test
    void rejectsAgentFailureAndExpiredSnapshot() throws Exception {
        when(agent.evaluate("rayflow", "enterprise", "token", INSTALLATION_ID, Duration.ofSeconds(10)))
                .thenReturn(new PulseAgentClient.LicenseSnapshot(
                        "enterprise",
                        false,
                        null,
                        null,
                        null,
                        Map.of(),
                        List.of(),
                        "",
                        "",
                        "license has expired",
                        "0.1.0"));
        assertFalse(service("enterprise", "token").isLicensed());

        when(agent.evaluate("rayflow", "enterprise", "expired", INSTALLATION_ID, Duration.ofSeconds(10)))
                .thenReturn(new PulseAgentClient.LicenseSnapshot(
                        "enterprise",
                        true,
                        "RayFlow Test",
                        "enterprise",
                        Instant.now().minusSeconds(60).toString(),
                        Map.of("platform_branding", true),
                        List.of("platform_branding"),
                        "hash",
                        "lic_test",
                        "",
                        "0.1.0"));
        assertFalse(service("enterprise", "expired").isLicensed());
    }

    private EditionService service(String edition, String token) {
        RayflowCoreProperties properties = new RayflowCoreProperties(
                "UTC", edition, token, "test", new RayflowCoreProperties.Pulse(240, 30));
        return new EditionService(properties, identity, agent, jdbcTemplate, secretCipher);
    }
}
