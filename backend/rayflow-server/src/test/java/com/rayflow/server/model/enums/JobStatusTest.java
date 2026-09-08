package com.rayflow.server.model.enums;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class JobStatusTest {

    @Test
    void shouldNormalizeRuntimeStates() {
        assertThat(JobStatus.normalizeRuntimeState("RESTARTING")).isEqualTo("RUNNING");
        assertThat(JobStatus.isRestartingRuntimeState(" restarting ")).isTrue();
        assertThat(JobStatus.normalizeRuntimeState("FAILING")).isEqualTo("FAILED");
        assertThat(JobStatus.normalizeRuntimeState("CANCELLED")).isEqualTo("CANCELED");
    }

    @Test
    void shouldIdentifyTerminalAndActiveStates() {
        assertThat(JobStatus.isTerminal("STOPPED")).isTrue();
        assertThat(JobStatus.isTerminal("RUNNING")).isFalse();
        assertThat(JobStatus.isActive("SUBMITTING")).isTrue();
        assertThat(JobStatus.isStartBlocked("CREATED")).isFalse();
        assertThat(JobStatus.isStartBlocked("SUBMITTING")).isTrue();
        assertThat(JobStatus.isStartBlocked("RUNNING")).isTrue();
    }
}
