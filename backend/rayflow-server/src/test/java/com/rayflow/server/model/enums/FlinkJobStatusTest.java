package com.rayflow.server.model.enums;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class FlinkJobStatusTest {

    @Test
    void shouldNormalizeRuntimeStates() {
        assertThat(FlinkJobStatus.normalizeRuntimeState("RESTARTING")).isEqualTo("RUNNING");
        assertThat(FlinkJobStatus.isRestartingRuntimeState(" restarting ")).isTrue();
        assertThat(FlinkJobStatus.normalizeRuntimeState("FAILING")).isEqualTo("FAILED");
        assertThat(FlinkJobStatus.normalizeRuntimeState("CANCELLED")).isEqualTo("CANCELED");
    }

    @Test
    void shouldIdentifyTerminalAndActiveStates() {
        assertThat(FlinkJobStatus.isTerminal("STOPPED")).isTrue();
        assertThat(FlinkJobStatus.isTerminal("RUNNING")).isFalse();
        assertThat(FlinkJobStatus.isActive("SUBMITTING")).isTrue();
        assertThat(FlinkJobStatus.isStartBlocked("CREATED")).isFalse();
        assertThat(FlinkJobStatus.isStartBlocked("SUBMITTING")).isTrue();
        assertThat(FlinkJobStatus.isStartBlocked("RUNNING")).isTrue();
    }
}
