package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class SchedulerCronServiceTest {

    private final SchedulerCronService service = new SchedulerCronService();

    @Test
    void supportsFiveFieldCron() {
        LocalDateTime next = service.nextRunTime("0 12 * * *", LocalDateTime.of(2026, 7, 17, 11, 0));

        assertEquals(LocalDateTime.of(2026, 7, 17, 12, 0), next);
    }

    @Test
    void supportsSixFieldCron() {
        LocalDateTime next = service.nextRunTime("30 0 12 * * ?", LocalDateTime.of(2026, 7, 17, 11, 0));

        assertEquals(LocalDateTime.of(2026, 7, 17, 12, 0, 30), next);
    }

    @Test
    void supportsSevenFieldCronWhenYearIsWildcard() {
        LocalDateTime next = service.nextRunTime("0 0 12 * * ? *", LocalDateTime.of(2026, 7, 17, 11, 0));

        assertEquals(LocalDateTime.of(2026, 7, 17, 12, 0), next);
    }

    @Test
    void rejectsSevenFieldCronWithSpecificYear() {
        assertThrows(BusinessException.class, () ->
                service.nextRunTime("0 0 12 * * ? 2026", LocalDateTime.of(2026, 7, 17, 11, 0)));
    }
}
