package com.rayflow.server.service;

import org.junit.jupiter.api.Test;
import java.util.LinkedHashMap;
import java.util.Map;
import static org.junit.jupiter.api.Assertions.*;

class CheckpointRetentionTest {
    @Test
    void preservesExplicitNewValueAndRemovesLegacyDuplicate() {
        Map<String, Object> config = new LinkedHashMap<>(Map.of(
                "state.checkpoints.num-retained", "10", "execution.checkpointing.num-retained", "5"));
        JobRuntimeService.normalizeCheckpointRetention(config, 3);
        assertEquals(Map.of("execution.checkpointing.num-retained", "5"), config);
    }

    @Test
    void migratesLegacyValueAndUsesDefaultOnlyWhenAbsent() {
        Map<String, Object> config = new LinkedHashMap<>(Map.of("state.checkpoints.num-retained", 7));
        JobRuntimeService.normalizeCheckpointRetention(config, 3);
        assertEquals(Map.of("execution.checkpointing.num-retained", 7), config);
        config.clear();
        JobRuntimeService.normalizeCheckpointRetention(config, 3);
        assertEquals(Map.of("execution.checkpointing.num-retained", "3"), config);
    }
}
