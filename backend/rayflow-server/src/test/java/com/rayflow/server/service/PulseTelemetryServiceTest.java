package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.config.properties.RayflowCoreProperties;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.util.Map;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class PulseTelemetryServiceTest {

    @Test
    void resolvesEnvironmentDefaultHeartbeatUrls() {
        org.junit.jupiter.api.Assertions.assertEquals(
                "https://pulse.szplanner.com/api/rayflow/v1/telemetry/heartbeat",
                PulseTelemetryService.defaultHeartbeatUrl("production"));
        org.junit.jupiter.api.Assertions.assertEquals(
                "http://host.docker.internal:7080/api/rayflow/v1/telemetry/heartbeat",
                PulseTelemetryService.defaultHeartbeatUrl("development"));
    }

    @Test
    void submitsTelemetryThroughPulseAgent() throws Exception {
        InstallationIdentityService identity = mock(InstallationIdentityService.class);
        when(identity.getInstallationId()).thenReturn("3f1a4be5-8284-4b22-8099-ee2ab067e167");
        RayflowCoreProperties properties = new RayflowCoreProperties(
                "UTC", "enterprise", "token", "test", new RayflowCoreProperties.Pulse("http://pulse.test/heartbeat", 240, 10));
        EditionService editionService = mock(EditionService.class);
        when(editionService.isLicensed()).thenReturn(true);
        PulseAgentClient agent = mock(PulseAgentClient.class);
        when(agent.submitTelemetry(any(), eq(Duration.ofSeconds(10))))
                .thenReturn(new PulseAgentClient.TelemetryResult("accepted", "", "0.1.0"));
        com.rayflow.server.config.AppVersionProvider version = mock(com.rayflow.server.config.AppVersionProvider.class);
        when(version.getVersion()).thenReturn("1.0.9");
        com.rayflow.server.mapper.TenantMapper tenants = mock(com.rayflow.server.mapper.TenantMapper.class);
        com.rayflow.server.mapper.UserMapper users = mock(com.rayflow.server.mapper.UserMapper.class);
        com.rayflow.server.mapper.FlinkJobMapper jobs = mock(com.rayflow.server.mapper.FlinkJobMapper.class);
        com.rayflow.server.mapper.SchedulerWorkflowMapper workflows = mock(com.rayflow.server.mapper.SchedulerWorkflowMapper.class);
        when(tenants.selectCount(null)).thenReturn(0L);
        when(users.selectCount(null)).thenReturn(0L);
        when(jobs.selectCount(null)).thenReturn(0L);
        when(workflows.selectCount(null)).thenReturn(0L);
        PulseTelemetryService service = new PulseTelemetryService(
                properties, editionService, agent, identity, version, tenants, users, jobs, workflows, new ObjectMapper());

        service.sendHeartbeat();

        verify(agent).submitTelemetry(any(Map.class), eq(Duration.ofSeconds(10)));
    }
}
