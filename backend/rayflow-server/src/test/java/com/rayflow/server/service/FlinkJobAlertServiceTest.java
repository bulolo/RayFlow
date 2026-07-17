package com.rayflow.server.service;

import com.rayflow.server.model.entity.FlinkJob;
import org.junit.jupiter.api.Test;

import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

class FlinkJobAlertServiceTest {

    private final NotificationChannelService notificationChannelService = mock(NotificationChannelService.class);
    private final FlinkJobAlertService service = new FlinkJobAlertService(notificationChannelService);

    @Test
    void sendsToConfiguredChannelWhenRuleMatches() {
        FlinkJob job = job();
        job.setAlertChannelId(12L);
        job.setAlertRule("FAILED,CANCELED");

        service.notifyStatusChange(job, "RUNNING", "FAILED", "flink-1", "boom");

        verify(notificationChannelService).sendAlert(
                eq(12L),
                contains("运行失败告警"),
                contains("boom"),
                eq("FLINK_JOB"),
                eq(99L),
                eq("orders"));
    }

    @Test
    void skipsConfiguredChannelWhenRuleDoesNotMatch() {
        FlinkJob job = job();
        job.setAlertChannelId(12L);
        job.setAlertRule("FINISHED");

        service.notifyStatusChange(job, "RUNNING", "FAILED", "flink-1");

        verify(notificationChannelService, never()).sendAlert(
                eq(12L),
                contains("运行失败告警"),
                contains("作业 ID"),
                eq("FLINK_JOB"),
                eq(99L),
                eq("orders"));
    }

    @Test
    void skipsWhenNoJobChannelConfigured() {
        service.notifyStatusChange(job(), "SUBMITTING", "FAILED", null);

        verify(notificationChannelService, never()).sendAlert(
                eq(12L),
                contains("运行失败告警"),
                contains("作业 ID"),
                eq("FLINK_JOB"),
                eq(99L),
                eq("orders"));
    }

    private static FlinkJob job() {
        FlinkJob job = new FlinkJob();
        job.setId(99L);
        job.setTenantId(7L);
        job.setJobName("orders");
        return job;
    }
}
