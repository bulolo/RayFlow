package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.mapper.FlinkJobVersionMapper;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.FlinkJobExecution;
import com.rayflow.server.model.entity.FlinkJobVersion;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.response.flink.FlinkJobResponse;
import org.junit.jupiter.api.Test;

import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class FlinkJobAlertServiceTest {

    private final NotificationChannelService notificationChannelService = mock(NotificationChannelService.class);
    private final FlinkJobExecutionService flinkJobExecutionService = mock(FlinkJobExecutionService.class);
    private final FlinkJobVersionMapper flinkJobVersionMapper = mock(FlinkJobVersionMapper.class);
    private final UserService userService = mock(UserService.class);
    private final FlinkJobAlertService service = new FlinkJobAlertService(
            notificationChannelService,
            flinkJobExecutionService,
            flinkJobVersionMapper,
            new ObjectMapper(),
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
                contains("错误信息: boom"),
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

    @Test
    void usesAlertSettingsFromRunningVersionSnapshot() throws Exception {
        FlinkJob job = job();
        job.setCurrentExecutionId(31L);
        job.setAlertChannelId(null);
        job.setAlertRule("");

        FlinkJobExecution execution = new FlinkJobExecution();
        execution.setId(31L);
        execution.setVersionId(101L);
        execution.setCreatedBy(7L);
        when(flinkJobExecutionService.getById(31L)).thenReturn(execution);

        FlinkJobVersion version = new FlinkJobVersion();
        version.setId(101L);
        version.setSnapshotJson(new ObjectMapper().writeValueAsString(FlinkJobResponse.builder()
                .jobName("orders-v1")
                .alertChannelId(12L)
                .alertRule("FAILED")
                .build()));
        when(flinkJobVersionMapper.selectOne(any())).thenReturn(version);

        service.notifyStatusChange(job, "RUNNING", "FAILED", "flink-1", "boom");

        verify(notificationChannelService).sendAlert(
                eq(12L),
                contains("运行失败告警"),
                contains("作业名称: orders-v1"),
                eq("FLINK_JOB"),
                eq(99L),
                eq("orders-v1"));
    }

    @Test
    void fallsBackToCurrentAlertSettingsWhenOldVersionSnapshotHasNoAlertFields() throws Exception {
        FlinkJob job = job();
        job.setCurrentExecutionId(31L);
        job.setAlertChannelId(12L);
        job.setAlertRule("FAILED");

        FlinkJobExecution execution = new FlinkJobExecution();
        execution.setId(31L);
        execution.setVersionId(101L);
        when(flinkJobExecutionService.getById(31L)).thenReturn(execution);

        FlinkJobVersion version = new FlinkJobVersion();
        version.setId(101L);
        version.setSnapshotJson("{\"jobName\":\"orders-v1\"}");
        when(flinkJobVersionMapper.selectOne(any())).thenReturn(version);

        service.notifyStatusChange(job, "RUNNING", "FAILED", "flink-1");

        verify(notificationChannelService).sendAlert(
                eq(12L),
                contains("运行失败告警"),
                contains("作业名称: orders-v1"),
                eq("FLINK_JOB"),
                eq(99L),
                eq("orders-v1"));
    }

    private static FlinkJob job() {
        FlinkJob job = new FlinkJob();
        job.setId(99L);
        job.setTenantId(7L);
        job.setJobName("orders");
        return job;
    }
}
