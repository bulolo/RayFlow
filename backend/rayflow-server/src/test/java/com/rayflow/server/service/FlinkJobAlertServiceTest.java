package com.rayflow.server.service;

import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.User;
import org.junit.jupiter.api.Test;

import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class FlinkJobAlertServiceTest {

    private final NotificationChannelService notificationChannelService = mock(NotificationChannelService.class);
    private final FlinkJobExecutionService flinkJobExecutionService = mock(FlinkJobExecutionService.class);
    private final UserService userService = mock(UserService.class);
    private final FlinkJobAlertService service = new FlinkJobAlertService(
            notificationChannelService,
            flinkJobExecutionService,
            userService);

    @Test
    void sendsToConfiguredChannelWhenRuleMatches() {
        FlinkJob job = job();
        job.setAlertChannelId(12L);
        job.setAlertRule("FAILED,CANCELED");
        job.setCreatedBy(7L);
        User user = new User();
        user.setId(7L);
        user.setNickname("陈逸皋");
        when(userService.getById(7L)).thenReturn(user);

        service.notifyStatusChange(job, "RUNNING", "FAILED", "flink-1", "boom");

        verify(notificationChannelService).sendAlert(
                eq(12L),
                contains("运行失败告警"),
                contains("操作人: 陈逸皋"),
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
