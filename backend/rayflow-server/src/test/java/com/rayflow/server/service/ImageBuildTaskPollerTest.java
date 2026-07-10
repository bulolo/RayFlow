package com.rayflow.server.service;

import com.rayflow.server.model.entity.FlinkJobVersion;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ImageBuildTaskPollerTest {

    @Test
    void retryTimeoutUsesLatestBuildStartInsteadOfVersionCreation() {
        LocalDateTime now = LocalDateTime.of(2026, 7, 10, 12, 0);
        FlinkJobVersion version = new FlinkJobVersion();
        version.setCreatedAt(now.minusDays(7));
        version.setUpdatedAt(now.minusSeconds(30));

        assertFalse(ImageBuildTaskPoller.isTimedOut(version, 900, now));

        version.setUpdatedAt(now.minusSeconds(901));
        assertTrue(ImageBuildTaskPoller.isTimedOut(version, 900, now));
    }
}
