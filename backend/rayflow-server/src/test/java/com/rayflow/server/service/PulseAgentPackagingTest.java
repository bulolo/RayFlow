package com.rayflow.server.service;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.assertj.core.api.Assertions.assertThat;

class PulseAgentPackagingTest {

    @Test
    void backendImagesInstallPulseAgent() throws IOException {
        Path backendDir = backendDir();
        for (String dockerfile : new String[] {"Dockerfile.dev", "Dockerfile.prod"}) {
            String content = Files.readString(backendDir.resolve(dockerfile));
            assertThat(content).contains("ARG TARGETARCH\n");
            assertThat(content).doesNotContain("ARG TARGETARCH=");
            assertThat(content).contains("COPY ");
            assertThat(content).contains("pulse-agent/");
            assertThat(content).contains("/opt/pulse/bin/pulse-agent");
            assertThat(content).contains("pulse-agent.sha256");
        }
    }

    private static Path backendDir() {
        Path cwd = Path.of(System.getProperty("user.dir")).toAbsolutePath().normalize();
        if (Files.exists(cwd.resolve("Dockerfile.dev"))) {
            return cwd;
        }
        Path parent = cwd.getParent();
        if (parent != null && Files.exists(parent.resolve("Dockerfile.dev"))) {
            return parent;
        }
        String multiModuleDir = System.getProperty("maven.multiModuleProjectDirectory");
        if (multiModuleDir != null) {
            return Path.of(multiModuleDir).toAbsolutePath().normalize();
        }
        return cwd;
    }
}
