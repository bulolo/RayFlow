package com.rayflow.server.service;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class FlinkJarResourceServiceTest {

    @Test
    void matchesExactMinorAndMajorCompatibilityRanges() {
        assertTrue(FlinkJarResourceService.isCompatibleFlinkVersion("2.2", "2.2.1"));
        assertTrue(FlinkJarResourceService.isCompatibleFlinkVersion("2.x", "2.2.1"));
        assertTrue(FlinkJarResourceService.isCompatibleFlinkVersion("2.2.1", "2.2.1"));
        assertFalse(FlinkJarResourceService.isCompatibleFlinkVersion("2.1", "2.2.1"));
        assertFalse(FlinkJarResourceService.isCompatibleFlinkVersion("", "2.2.1"));
    }
}
