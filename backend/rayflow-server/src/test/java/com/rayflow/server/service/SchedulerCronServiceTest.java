package com.rayflow.server.service;

import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;
import java.util.TimeZone;

import static org.junit.jupiter.api.Assertions.assertEquals;

class SchedulerCronServiceTest {

    private final SchedulerCronService service = new SchedulerCronService();

    @Test
    void nextRunTimeUsesWorkflowTimezoneAndReturnsSystemLocalTime() {
        TimeZone originalTimeZone = TimeZone.getDefault();
        TimeZone.setDefault(TimeZone.getTimeZone("UTC"));
        try {
            LocalDateTime baseTime = LocalDateTime.of(2026, 7, 20, 23, 0);
            LocalDateTime nextRunTime = service.nextRunTime("0 0 8 * * *", baseTime, "Asia/Shanghai");

            assertEquals(LocalDateTime.of(2026, 7, 21, 0, 0), nextRunTime);
        } finally {
            TimeZone.setDefault(originalTimeZone);
        }
    }
}
