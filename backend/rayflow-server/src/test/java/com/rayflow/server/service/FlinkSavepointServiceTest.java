package com.rayflow.server.service;

import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class FlinkSavepointServiceTest {

    @Test
    void expiresSavepointRequestsOnlyAfterConfiguredTimeout() {
        LocalDateTime now = LocalDateTime.of(2026, 10, 10, 12, 0);

        assertFalse(FlinkSavepointService.isSavepointPendingExpired(now.minusHours(1), now, 7_200_000));
        assertTrue(FlinkSavepointService.isSavepointPendingExpired(now.minusHours(2), now, 7_200_000));
        assertFalse(FlinkSavepointService.isSavepointPendingExpired(null, now, 7_200_000));
        assertFalse(FlinkSavepointService.isSavepointPendingExpired(now.minusHours(3), now, 0));
    }

    @Test
    void recognizesOperatorTerminalStatuses() {
        assertTrue(FlinkSavepointService.isSuccessfulSavepointStatus("SUCCEEDED"));
        assertTrue(FlinkSavepointService.isFailedSavepointStatus("ERROR"));
        assertTrue(FlinkSavepointService.isFailedSavepointStatus("CANCELLED"));
        assertFalse(FlinkSavepointService.isFailedSavepointStatus("TRIGGERING"));
    }
}
