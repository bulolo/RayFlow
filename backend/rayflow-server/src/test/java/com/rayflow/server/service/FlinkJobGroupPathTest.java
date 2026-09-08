package com.rayflow.server.service;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

class FlinkJobGroupPathTest {

    @Test
    void movesNestedGroupToRootWithoutLeadingSlash() {
        assertEquals("daily/orders", JobService.remapJobGroup("warehouse/daily/orders", "warehouse", ""));
    }

    @Test
    void preservesNestedPathWhenMovingBetweenGroups() {
        assertEquals("archive/daily/orders",
                JobService.remapJobGroup("warehouse/daily/orders", "warehouse", "archive"));
    }

    @Test
    void renamesTheSourceGroupItself() {
        assertEquals("archive", JobService.remapJobGroup("warehouse", "warehouse", "archive"));
    }
}
