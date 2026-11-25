package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class SchedulerWorkflowSnapshotTest {

    @Test
    void distinguishesExplicitlyClearedSettingsFromFieldsMissingInLegacySnapshots() throws Exception {
        var snapshot = SchedulerWorkflowSnapshot.read(new ObjectMapper(), """
                {"workflow":{"alertChannelId":null},"nodes":[],"edges":[]}
                """);

        assertThat(snapshot.hasWorkflowSettings()).isTrue();
        assertThat(snapshot.hasWorkflowField("alertChannelId")).isTrue();
        assertThat(snapshot.definition().getWorkflow().getAlertChannelId()).isNull();
        assertThat(snapshot.hasWorkflowField("executionMode")).isFalse();
    }
}
