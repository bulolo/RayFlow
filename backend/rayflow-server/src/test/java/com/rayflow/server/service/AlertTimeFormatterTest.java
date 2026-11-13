package com.rayflow.server.service;

import com.rayflow.server.config.properties.RayflowCoreProperties;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.time.LocalDateTime;

import static org.junit.jupiter.api.Assertions.assertEquals;

class AlertTimeFormatterTest {
    @ParameterizedTest
    @CsvSource({
            "Asia/Shanghai, 2026-11-13T20:30:00, 2026-11-14 04:30:00 +08:00 [Asia/Shanghai]",
            "UTC, 2026-11-13T20:30:00, 2026-11-13 20:30:00 Z [UTC]",
            "America/New_York, 2026-07-20T01:56:27, 2026-07-19 21:56:27 -04:00 [America/New_York]",
            "America/New_York, 2026-11-13T20:30:00, 2026-11-13 15:30:00 -05:00 [America/New_York]"
    })
    void convertsUtcExecutionTimeToConfiguredZone(String zone, String utcTime, String expected) {
        assertEquals(expected, formatter(zone).format(LocalDateTime.parse(utcTime)));
    }

    @Test
    void missingTimeIsDisplayedAsDash() {
        assertEquals("-", formatter("Asia/Shanghai").format(null));
    }

    @Test
    void missingTimezoneDefaultsToUtc() {
        assertEquals("2026-11-13 20:30:00 Z [UTC]",
                formatter(null).format(LocalDateTime.of(2026, 11, 13, 20, 30)));
    }

    private AlertTimeFormatter formatter(String zone) {
        return new AlertTimeFormatter(new RayflowCoreProperties(zone, null, null, null, null));
    }
}
