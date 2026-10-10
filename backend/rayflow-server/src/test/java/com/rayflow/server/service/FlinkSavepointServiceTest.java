package com.rayflow.server.service;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class FlinkSavepointServiceTest {

    @Test
    void recognizesOperatorTerminalStatuses() {
        assertTrue(FlinkSavepointService.isSuccessfulSavepointStatus("SUCCEEDED"));
        assertTrue(FlinkSavepointService.isFailedSavepointStatus("ERROR"));
        assertTrue(FlinkSavepointService.isFailedSavepointStatus("CANCELLED"));
        assertFalse(FlinkSavepointService.isFailedSavepointStatus("TRIGGERING"));
    }
}
