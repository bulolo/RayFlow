package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.mapper.FlinkJobVersionMapper;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.FlinkJobExecution;
import com.rayflow.server.model.entity.FlinkJobVersion;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.response.flink.FlinkJobResponse;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.LocalDateTime;

import static org.junit.jupiter.api.Assertions.assertTrue;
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
    private final FlinkClusterService flinkClusterService = mock(FlinkClusterService.class);
    private final FlinkJobAlertService service = new FlinkJobAlertService(
            notificationChannelService,
            flinkJobExecutionService,
            flinkJobVersionMapper,
            new ObjectMapper(),
            userService,
            flinkClusterService);

    @Test
    void sendsToConfiguredChannelWhenRuleMatches() {
        FlinkJob job = job();
        job.setAlertChannelId(12L);
        job.setAlertRule("FAILED,CANCELED");
        job.setCreatedBy(7L);
        job.setClusterId(3L);
        job.setSubmitType("SQL_GATEWAY");
        job.setExecutionMode("standalone");
        job.setCurrentExecutionId(31L);
        FlinkJobExecution execution = new FlinkJobExecution();
        execution.setId(31L);
        execution.setCreatedBy(7L);
        execution.setStartTime(LocalDateTime.of(2026, 8, 10, 0, 50, 1));
        execution.setEndTime(LocalDateTime.of(2026, 8, 10, 1, 7, 28));
        execution.setDuration(1047000L);
        User user = new User();
        user.setId(7L);
        user.setNickname("陈逸皋");
        when(flinkJobExecutionService.getSummaryById(31L)).thenReturn(execution);
        when(userService.getById(7L)).thenReturn(user);
        when(flinkClusterService.getById(3L)).thenReturn(runtime());

        service.notifyStatusChange(job, "RUNNING", "FAILED", "flink-1", "boom");

        ArgumentCaptor<String> contentCaptor = ArgumentCaptor.forClass(String.class);
        verify(notificationChannelService).sendAlert(
                eq(12L),
                contains("运行失败告警"),
                contentCaptor.capture(),
                eq("FLINK_JOB"),
                eq(99L),
                eq("orders"));
        String content = contentCaptor.getValue();
        assertTrue(content.contains("Flink 运行时: Standalone Prod (2.1.0)"));
        assertTrue(content.contains("部署模式: Standalone Session"));
        assertTrue(content.contains("提交方式: SQL Gateway"));
        assertTrue(content.contains("开始时间: 2026-08-10 00:50:01"));
        assertTrue(content.contains("结束时间: 2026-08-10 01:07:28"));
        assertTrue(content.contains("运行耗时: 17 分 27 秒"));
        assertTrue(content.contains("错误信息: boom"));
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
    void sendsRestartAlertThroughExistingFailedRule() {
        FlinkJob job = job();
        job.setAlertChannelId(12L);
        job.setAlertRule("FAILED");

        service.notifyRestart(job, null, "RUNNING", "flink-1", "task failure");

        verify(notificationChannelService).sendAlert(
                eq(12L),
                contains("自动重启告警"),
                contains("错误信息: task failure"),
                eq("FLINK_JOB"),
                eq(99L),
                eq("orders"));
    }

    @Test
    void skipsRestartAlertWhenFailedRuleIsDisabled() {
        FlinkJob job = job();
        job.setAlertChannelId(12L);
        job.setAlertRule("FINISHED");

        service.notifyRestart(job, null, "RUNNING", "flink-1", "task failure");

        verify(notificationChannelService, never()).sendAlert(
                any(), contains("自动重启告警"), any(), any(), any(), any());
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
        when(flinkJobExecutionService.getSummaryById(31L)).thenReturn(execution);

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
    void usesAlertSettingsFromDraftExecutionSnapshot() {
        FlinkJob job = job();
        job.setCurrentExecutionId(31L);
        job.setAlertChannelId(null);

        FlinkJobExecution execution = new FlinkJobExecution();
        execution.setId(31L);
        when(flinkJobExecutionService.getSummaryById(31L)).thenReturn(execution);
        FlinkJobExecution runtimeReference = new FlinkJobExecution();
        runtimeReference.setId(31L);
        runtimeReference.setSubmitPayload("{\"jobName\":\"orders-debug\",\"alertChannelId\":12,\"alertRule\":\"FAILED\"}");
        when(flinkJobExecutionService.getRuntimeReferenceById(31L)).thenReturn(runtimeReference);

        service.notifyStatusChange(job, "RUNNING", "FAILED", "flink-1");

        verify(notificationChannelService).sendAlert(
                eq(12L),
                contains("运行失败告警"),
                contains("作业名称: orders-debug"),
                eq("FLINK_JOB"),
                eq(99L),
                eq("orders-debug"));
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
        when(flinkJobExecutionService.getSummaryById(31L)).thenReturn(execution);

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

    private static FlinkCluster runtime() {
        FlinkCluster cluster = new FlinkCluster();
        cluster.setId(3L);
        cluster.setClusterName("Standalone Prod");
        cluster.setClusterType("standalone");
        cluster.setDeploymentMode("session");
        cluster.setFlinkVersion("2.1.0");
        return cluster;
    }
}
