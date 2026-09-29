package com.rayflow.server.service;

import com.rayflow.server.config.AppVersionProvider;
import com.rayflow.server.config.properties.RayflowCoreProperties;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.mapper.SchedulerWorkflowMapper;
import com.rayflow.server.mapper.TenantMapper;
import com.rayflow.server.mapper.UserMapper;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.Duration;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class PulseTelemetryServiceTest {

    @Test
    void submitsTelemetryForLicensedEnterpriseEdition() throws Exception {
        InstallationIdentityService identity = mock(InstallationIdentityService.class);
        when(identity.getInstallationId()).thenReturn("3f1a4be5-8284-4b22-8099-ee2ab067e167");
        RayflowCoreProperties properties = new RayflowCoreProperties(
                "UTC",
                "enterprise",
                "token",
                "development",
                new RayflowCoreProperties.Pulse(240, 10));
        EditionService editionService = mock(EditionService.class);
        when(editionService.licenseInfo()).thenReturn(new EditionService.LicenseInfo("Test", java.util.List.of(), null));
        when(editionService.isLicensed()).thenReturn(true);
        PulseAgentClient agent = mock(PulseAgentClient.class);
        when(agent.submitTelemetry(any(), eq(Duration.ofSeconds(10))))
                .thenReturn(new PulseAgentClient.TelemetryResult("accepted", "", "0.1.0"));
        AppVersionProvider version = mock(AppVersionProvider.class);
        when(version.getVersion()).thenReturn("1.0.9");
        TenantMapper tenants = mock(TenantMapper.class);
        UserMapper users = mock(UserMapper.class);
        JobMapper jobs = mock(JobMapper.class);
        SchedulerWorkflowMapper workflows = mock(SchedulerWorkflowMapper.class);
        when(tenants.selectCount(null)).thenReturn(0L);
        when(users.selectCount(null)).thenReturn(0L);
        when(jobs.selectCount(null)).thenReturn(0L);
        when(workflows.selectCount(null)).thenReturn(0L);
        PulseTelemetryService service = new PulseTelemetryService(
                properties, editionService, agent, identity, version, tenants, users, jobs, workflows);

        service.sendHeartbeat();

        ArgumentCaptor<Map<String, Object>> request = ArgumentCaptor.forClass(Map.class);
        verify(agent, atLeastOnce()).submitTelemetry(request.capture(), eq(Duration.ofSeconds(10)));
        assertFalse(request.getValue().containsKey("endpoint"));
        @SuppressWarnings("unchecked")
        Map<String, Object> telemetry = (Map<String, Object>) request.getValue().get("telemetry");
        @SuppressWarnings("unchecked")
        Map<String, Object> health = (Map<String, Object>) telemetry.get("health");
        assertTrue((Boolean) health.get("license_valid"));
    }

    @Test
    void skipsTelemetryForCommunityEdition() {
        RayflowCoreProperties properties = new RayflowCoreProperties(
                "UTC",
                "community",
                "",
                "development",
                new RayflowCoreProperties.Pulse(240, 10));
        EditionService editionService = mock(EditionService.class);
        PulseAgentClient agent = mock(PulseAgentClient.class);
        PulseTelemetryService service = new PulseTelemetryService(
                properties,
                editionService,
                agent,
                mock(InstallationIdentityService.class),
                mock(AppVersionProvider.class),
                mock(TenantMapper.class),
                mock(UserMapper.class),
                mock(JobMapper.class),
                mock(SchedulerWorkflowMapper.class));

        service.sendHeartbeat();

        verifyNoInteractions(agent);
    }
}
