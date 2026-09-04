package com.rayflow.server.model.enums;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class FlinkExecutionStatusTest {

    @Test
    void shouldDetectTerminalAliases() {
        assertThat(FlinkExecutionStatus.isTerminal("FINISHED")).isTrue();
        assertThat(FlinkExecutionStatus.isTerminal("CANCELLED")).isTrue();
        assertThat(FlinkExecutionStatus.isTerminal("RUNNING")).isFalse();
    }

    @Test
    void shouldDetectActiveExecutionStates() {
        assertThat(FlinkExecutionStatus.isActive("RESTARTING")).isTrue();
        assertThat(FlinkExecutionStatus.isActive("RUNNING")).isTrue();
        assertThat(FlinkExecutionStatus.isActive("FAILED")).isFalse();
    }

    @Test
    void shouldResolveRetentionByTerminalStatus() {
        assertThat(FlinkExecutionStatus.retentionSeconds("FAILED", 1, 2, 3)).isEqualTo(2);
        assertThat(FlinkExecutionStatus.retentionSeconds("STOPPED", 1, 2, 3)).isEqualTo(3);
        assertThat(FlinkExecutionStatus.retentionSeconds("FINISHED", 1, 2, 3)).isEqualTo(1);
    }
}
