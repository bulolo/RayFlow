package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.config.AppVersionProvider;
import com.rayflow.server.config.properties.RayflowCoreProperties;
import com.rayflow.server.mapper.FlinkJobMapper;
import com.rayflow.server.mapper.SchedulerWorkflowMapper;
import com.rayflow.server.mapper.TenantMapper;
import com.rayflow.server.mapper.UserMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.TimeUnit;

@Slf4j
@Service
@RequiredArgsConstructor
public class PulseTelemetryService {

    private static final Instant STARTED_AT = Instant.now();

    private final RayflowCoreProperties coreProperties;
    private final EditionService editionService;
    private final PulseAgentClient pulseAgentClient;
    private final InstallationIdentityService installationIdentityService;
    private final AppVersionProvider appVersionProvider;
    private final TenantMapper tenantMapper;
    private final UserMapper userMapper;
    private final FlinkJobMapper flinkJobMapper;
    private final SchedulerWorkflowMapper schedulerWorkflowMapper;
    private final ObjectMapper objectMapper;

    @Scheduled(
            initialDelay = 10,
            fixedDelayString = "${PULSE_HEARTBEAT_INTERVAL_SECONDS:240}",
            timeUnit = TimeUnit.SECONDS)
    public void sendHeartbeat() {
        if (!editionService.isLicensed()) {
            return;
        }
        try {
            Map<String, Object> requestBody = Map.of(
                    "product", "rayflow",
                    "license_key", coreProperties.licenseKey(),
                    "installation_id", installationIdentityService.getInstallationId(),
                    "endpoint", resolveHeartbeatUrl(),
                    "timeout_seconds", Math.max(1, coreProperties.pulse().heartbeatTimeoutSeconds()),
                    "telemetry", buildTelemetry());
            long timeoutSeconds = Math.max(1, coreProperties.pulse().heartbeatTimeoutSeconds());
            PulseAgentClient.TelemetryResult result = pulseAgentClient.submitTelemetry(
                    requestBody,
                    Duration.ofSeconds(timeoutSeconds));
            if (!"accepted".equals(result.status())) {
                throw new IllegalStateException("Pulse Agent rejected heartbeat: " + result.error());
            }
        } catch (Exception ex) {
            log.debug("Pulse heartbeat failed: {}", ex.getMessage());
        }
    }

    Map<String, Object> buildTelemetry() {
        Map<String, Object> telemetry = new LinkedHashMap<>();
        telemetry.put("schema_version", 1);
        telemetry.put("app_version", appVersionProvider.getVersion());
        telemetry.put("environment", coreProperties.environment());
        telemetry.put("product", "rayflow");
        telemetry.put("instance", Map.of(
                "deployment_id", installationIdentityService.getInstallationId(),
                "hostname", hostname()));
        telemetry.put("runtime", Map.of(
                "os_name", System.getProperty("os.name", "unknown"),
                "os_version", System.getProperty("os.version", "unknown"),
                "arch", System.getProperty("os.arch", "unknown"),
                "language", "java",
                "language_version", System.getProperty("java.version", "unknown")));
        telemetry.put("domains", Map.of());
        telemetry.put("resources", Map.of("cpu_cores", Runtime.getRuntime().availableProcessors()));
        telemetry.put("health", Map.of("boot_ok", true, "license_valid", editionService.isLicensed()));
        telemetry.put("metrics", Map.of(
                "tenants", tenantMapper.selectCount(null),
                "users", userMapper.selectCount(null),
                "flink_jobs", flinkJobMapper.selectCount(null),
                "scheduler_workflows", schedulerWorkflowMapper.selectCount(null)));
        telemetry.put("uptime_seconds", Duration.between(STARTED_AT, Instant.now()).toSeconds());
        return telemetry;
    }

    private String resolveHeartbeatUrl() {
        if (coreProperties.pulse() != null && StringUtils.hasText(coreProperties.pulse().heartbeatUrl())) {
            return coreProperties.pulse().heartbeatUrl();
        }
        return defaultHeartbeatUrl(coreProperties.environment());
    }

    static String defaultHeartbeatUrl(String environment) {
        if ("production".equals(environment)) {
            return "https://pulse.szplanner.com/api/rayflow/v1/telemetry/heartbeat";
        }
        return "http://host.docker.internal:7080/api/rayflow/v1/telemetry/heartbeat";
    }

    private static String hostname() {
        String hostname = System.getenv("HOSTNAME");
        return StringUtils.hasText(hostname) ? hostname : "unknown";
    }
}
