package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import jakarta.annotation.PreDestroy;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.ProtocolFamily;
import java.net.StandardProtocolFamily;
import java.net.UnixDomainSocketAddress;
import java.nio.ByteBuffer;
import java.nio.channels.SocketChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;

@Slf4j
@Service
@RequiredArgsConstructor
public class PulseAgentClient {

    private static final String DEFAULT_SOCKET = "/run/pulse/agent.sock";
    private static final String DEFAULT_BIN = "/opt/pulse/bin/pulse-agent";
    private static final ProtocolFamily UNIX = StandardProtocolFamily.UNIX;

    private final ObjectMapper objectMapper;
    private Process process;

    public LicenseSnapshot evaluate(
            String product,
            String edition,
            String licenseKey,
            String installationId,
            Duration timeout) throws IOException {
        Map<String, Object> request = new LinkedHashMap<>();
        request.put("product", product);
        request.put("edition", edition);
        request.put("license_key", licenseKey);
        request.put("installation_id", installationId);
        return post("/v1/license/evaluate", request, timeout, LicenseSnapshot.class);
    }

    public TelemetryResult submitTelemetry(Map<String, Object> payload, Duration timeout) throws IOException {
        return post("/v1/telemetry/submit", payload, timeout, TelemetryResult.class);
    }

    private <T> T post(String path, Map<String, Object> payload, Duration timeout, Class<T> responseType) throws IOException {
        IOException lastError = null;
        for (int attempt = 0; attempt < 2; attempt++) {
            try {
                return postOnce(path, payload, timeout, responseType);
            } catch (IOException ex) {
                lastError = ex;
                if (attempt == 0) {
                    resetStaleAgent();
                }
            }
        }
        throw lastError;
    }

    private <T> T postOnce(String path, Map<String, Object> payload, Duration timeout, Class<T> responseType) throws IOException {
        ensureAgent(timeout);
        byte[] body = objectMapper.writeValueAsBytes(payload);
        String header = "POST " + path + " HTTP/1.1\r\n"
                + "Host: pulse-agent\r\n"
                + "Content-Type: application/json\r\n"
                + "Content-Length: " + body.length + "\r\n"
                + "Connection: close\r\n\r\n";

        try (SocketChannel channel = SocketChannel.open(UNIX)) {
            channel.connect(UnixDomainSocketAddress.of(socketPath()));
            channel.write(ByteBuffer.wrap(header.getBytes(StandardCharsets.UTF_8)));
            channel.write(ByteBuffer.wrap(body));

            ByteBuffer buffer = ByteBuffer.allocate(8192);
            ByteArrayOutputStream response = new ByteArrayOutputStream();
            while (channel.read(buffer) > 0) {
                buffer.flip();
                response.write(buffer.array(), buffer.position(), buffer.remaining());
                buffer.clear();
            }
            String raw = response.toString(StandardCharsets.UTF_8);
            int split = raw.indexOf("\r\n\r\n");
            if (split < 0) {
                throw new IOException("Pulse Agent returned an invalid HTTP response");
            }
            String statusLine = raw.lines().findFirst().orElse("");
            if (!statusLine.contains(" 200 ")) {
                throw new IOException("Pulse Agent returned " + statusLine);
            }
            return objectMapper.readValue(raw.substring(split + 4), responseType);
        }
    }

    private synchronized void resetStaleAgent() {
        if (process != null && process.isAlive()) {
            process.destroy();
        }
        process = null;
        try {
            Files.deleteIfExists(Path.of(socketPath()));
        } catch (IOException ex) {
            log.debug("Failed to remove stale Pulse Agent socket", ex);
        }
    }

    private synchronized void ensureAgent(Duration timeout) throws IOException {
        Path socket = Path.of(socketPath());
        if (Files.exists(socket)) {
            return;
        }
        String bin = agentBin();
        if (!Files.exists(Path.of(bin))) {
            throw new IOException("Pulse Agent binary not found: " + bin);
        }
        Path parent = socket.getParent();
        if (parent != null) {
            Files.createDirectories(parent);
        }
        ProcessBuilder builder = new ProcessBuilder(bin);
        builder.environment().put("PULSE_AGENT_SOCKET", socket.toString());
        builder.redirectOutput(ProcessBuilder.Redirect.DISCARD);
        builder.redirectError(ProcessBuilder.Redirect.DISCARD);
        process = builder.start();
        long deadline = System.nanoTime() + timeout.toNanos();
        while (System.nanoTime() < deadline) {
            if (Files.exists(socket)) {
                return;
            }
            if (!process.isAlive()) {
                throw new IOException("Pulse Agent exited during startup with code " + process.exitValue());
            }
            try {
                TimeUnit.MILLISECONDS.sleep(100);
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
                throw new IOException("Interrupted while starting Pulse Agent", ex);
            }
        }
        throw new IOException("Pulse Agent did not create socket within startup timeout");
    }

    @PreDestroy
    public void stop() {
        if (process != null && process.isAlive()) {
            process.destroy();
        }
    }

    private static String socketPath() {
        String value = System.getenv("PULSE_AGENT_SOCKET");
        return StringUtils.hasText(value) ? value : DEFAULT_SOCKET;
    }

    private static String agentBin() {
        String value = System.getenv("PULSE_AGENT_BIN");
        return StringUtils.hasText(value) ? value : DEFAULT_BIN;
    }

    public record LicenseSnapshot(
            String edition,
            @JsonProperty("is_licensed") Boolean isLicensed,
            String customer,
            @JsonProperty("license_type") String licenseType,
            @JsonProperty("expires_at") String expiresAt,
            Map<String, Object> features,
            @JsonProperty("feature_keys") List<String> featureKeys,
            @JsonProperty("license_hash") String licenseHash,
            @JsonProperty("jwt_id") String jwtId,
            String error,
            @JsonProperty("agent_version") String agentVersion) {
    }

    public record TelemetryResult(
            String status,
            String error,
            @JsonProperty("agent_version") String agentVersion) {
    }
}
