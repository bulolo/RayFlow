package com.rayflow.server.service;

import com.rayflow.server.config.properties.RayflowCoreProperties;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.mapper.JobVersionMapper;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobExecution;
import com.rayflow.server.model.entity.JobVersion;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.response.job.JobResponse;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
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

class JobAlertServiceTest {

    @ParameterizedTest
    @CsvSource({"REST,FAILED", "REST,FINISHED", "REST,CANCELED", "SQL_GATEWAY,FAILED", "SQL_GATEWAY,FINISHED", "SQL_GATEWAY,CANCELED"})
    void sessionAlertsRespectRunningSnapshotRules(String submitType, String status) throws Exception {
        Job job = job();
        job.setCurrentExecutionId(31L);
        // Current draft enables cancellation, but the running version does not.
        job.setAlertChannelId(12L);
        job.setAlertRule("FAILED,FINISHED,CANCELED");
        JobExecution execution = new JobExecution();
        execution.setId(31L);
        execution.setVersionId(101L);
        when(jobExecutionService.getSummaryById(31L)).thenReturn(execution);
        JobVersion version = new JobVersion();
        version.setSnapshotJson(new ObjectMapper().writeValueAsString(JobResponse.builder()
                .jobName("session-job").clusterId(3L).executionMode("k8s-session").submitType(submitType)
                .alertChannelId(12L).alertRule("FAILED,FINISHED").build()));
        when(jobVersionMapper.selectOne(any())).thenReturn(version);
        FlinkCluster cluster = runtime();
        cluster.setClusterType("kubernetes");
        cluster.setDeploymentMode("session");
        when(flinkClusterService.getById(3L)).thenReturn(cluster);

        service.notifyStatusChange(job, "RUNNING", status, "session-flink-job");

        verify(notificationChannelService, "CANCELED".equals(status) ? never() : org.mockito.Mockito.times(1))
                .sendAlert(eq(12L), any(), contains("部署模式: Kubernetes Session"), eq("FLINK_JOB"), eq(99L), eq("session-job"), any());
    }

    private final NotificationChannelService notificationChannelService = mock(NotificationChannelService.class);
    private final JobExecutionService jobExecutionService = mock(JobExecutionService.class);
    private final JobVersionMapper jobVersionMapper = mock(JobVersionMapper.class);
    private final UserService userService = mock(UserService.class);
    private final FlinkClusterService flinkClusterService = mock(FlinkClusterService.class);
    private final JobAlertService service = new JobAlertService(
            notificationChannelService,
            jobExecutionService,
            jobVersionMapper,
            new ObjectMapper(),
            userService,
            flinkClusterService,
            new AlertTimeFormatter(new RayflowCoreProperties("Asia/Shanghai", null, null, null, null)));

    @Test
    void usesDatabaseSqlSourceForJobAlerts() {
        Job job = job();
        job.setJobType("DB_SQL");
        job.setAlertChannelId(12L);
        job.setAlertRule("FAILED");

        service.notifyStatusChange(job, "RUNNING", "FAILED", null, "query failed");

        verify(notificationChannelService).sendAlert(eq(12L), contains("[DB SQL 作业]"),
                contains("query failed"), eq("DB_SQL_JOB"), eq(99L), eq("orders"), any());
    }

    @Test
    void sendsToConfiguredChannelWhenRuleMatches() {
        Job job = job();
        job.setAlertChannelId(12L);
        job.setAlertRule("FAILED,CANCELED");
        job.setCreatedBy(7L);
        job.setClusterId(3L);
        job.setSubmitType("SQL_GATEWAY");
        job.setExecutionMode("standalone");
        job.setCurrentExecutionId(31L);
        JobExecution execution = new JobExecution();
        execution.setId(31L);
        execution.setCreatedBy(7L);
        execution.setStartTime(LocalDateTime.of(2026, 8, 10, 0, 50, 1));
        execution.setEndTime(LocalDateTime.of(2026, 8, 10, 1, 7, 28));
        execution.setDuration(1047000L);
        User user = new User();
        user.setId(7L);
        user.setNickname("陈逸皋");
        when(jobExecutionService.getSummaryById(31L)).thenReturn(execution);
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
                eq("orders"), any());
        String content = contentCaptor.getValue();
        assertTrue(content.contains("Flink 运行时: Standalone Prod (2.1.0)"));
        assertTrue(content.contains("部署模式: Standalone Session"));
        assertTrue(content.contains("提交方式: SQL Gateway"));
        assertTrue(content.contains("开始时间: 2026-08-10 08:50:01 +08:00 [Asia/Shanghai]"));
        assertTrue(content.contains("结束时间: 2026-08-10 09:07:28 +08:00 [Asia/Shanghai]"));
        assertTrue(content.contains("运行耗时: 17 分 27 秒"));
        assertTrue(content.contains("错误信息: boom"));
    }

    @Test
    void doesNotSendAlertsForDraftDebugExecution() {
        Job job = job();
        job.setAlertChannelId(12L);
        job.setAlertRule("FAILED,FINISHED,CANCELED");
        job.setCurrentExecutionId(31L);
        JobExecution execution = new JobExecution();
        execution.setId(31L);
        execution.setVersionId(null);
        when(jobExecutionService.getSummaryById(31L)).thenReturn(execution);
        JobExecution runtimeReference = new JobExecution();
        runtimeReference.setId(31L);
        runtimeReference.setSubmitPayload("{\"versionName\":\"草稿\"}");
        when(jobExecutionService.getRuntimeReferenceById(31L)).thenReturn(runtimeReference);

        service.notifyStatusChange(job, "RUNNING", "FAILED", "flink-debug");

        verify(notificationChannelService, never()).sendAlert(any(), any(), any(), any(), any(), any(), any());
    }

    @Test
    void skipsConfiguredChannelWhenRuleDoesNotMatch() {
        Job job = job();
        job.setAlertChannelId(12L);
        job.setAlertRule("FINISHED");

        service.notifyStatusChange(job, "RUNNING", "FAILED", "flink-1");

        verify(notificationChannelService, never()).sendAlert(
                eq(12L),
                contains("运行失败告警"),
                contains("作业 ID"),
                eq("FLINK_JOB"),
                eq(99L),
                eq("orders"), any());
    }

    @Test
    void sendsRestartAlertThroughExistingFailedRule() {
        Job job = job();
        job.setAlertChannelId(12L);
        job.setAlertRule("FAILED");

        service.notifyRestart(job, null, "RUNNING", "flink-1", "task failure");

        verify(notificationChannelService).sendAlert(
                eq(12L),
                contains("Flink 作业重启告警"),
                contains("错误信息: task failure"),
                eq("FLINK_JOB"),
                eq(99L),
                eq("orders"), any());
    }

    @Test
    void skipsRestartAlertWhenFailedRuleIsDisabled() {
        Job job = job();
        job.setAlertChannelId(12L);
        job.setAlertRule("FINISHED");

        service.notifyRestart(job, null, "RUNNING", "flink-1", "task failure");

        verify(notificationChannelService, never()).sendAlert(
                any(), contains("Flink 作业重启告警"), any(), any(), any(), any(), any());
    }

    @Test
    void skipsRestartAlertForDraftDebugExecution() {
        Job job = job();
        job.setAlertChannelId(12L);
        job.setAlertRule("FAILED");
        job.setCurrentExecutionId(31L);
        JobExecution execution = new JobExecution();
        execution.setId(31L);
        when(jobExecutionService.getSummaryById(31L)).thenReturn(execution);
        JobExecution runtimeReference = new JobExecution();
        runtimeReference.setId(31L);
        runtimeReference.setSubmitPayload("{\"versionName\":\"草稿\"}");
        when(jobExecutionService.getRuntimeReferenceById(31L)).thenReturn(runtimeReference);

        service.notifyRestart(job, null, "RUNNING", "flink-debug", "task failure");

        verify(notificationChannelService, never()).sendAlert(any(), any(), any(), any(), any(), any(), any());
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
                eq("orders"), any());
    }

    @Test
    void usesAlertSettingsFromRunningVersionSnapshot() throws Exception {
        Job job = job();
        job.setCurrentExecutionId(31L);
        job.setAlertChannelId(null);
        job.setAlertRule("");

        JobExecution execution = new JobExecution();
        execution.setId(31L);
        execution.setVersionId(101L);
        execution.setCreatedBy(7L);
        when(jobExecutionService.getSummaryById(31L)).thenReturn(execution);

        JobVersion version = new JobVersion();
        version.setId(101L);
        version.setSnapshotJson(new ObjectMapper().writeValueAsString(JobResponse.builder()
                .jobName("orders-v1")
                .alertChannelId(12L)
                .alertRule("FAILED")
                .build()));
        when(jobVersionMapper.selectOne(any())).thenReturn(version);

        service.notifyStatusChange(job, "RUNNING", "FAILED", "flink-1", "boom");

        verify(notificationChannelService).sendAlert(
                eq(12L),
                contains("运行失败告警"),
                contains("作业名称: orders-v1"),
                eq("FLINK_JOB"),
                eq(99L),
                eq("orders-v1"), any());
    }

    @Test
    void usesAlertSettingsFromDraftExecutionSnapshot() {
        Job job = job();
        job.setCurrentExecutionId(31L);
        job.setAlertChannelId(null);

        JobExecution execution = new JobExecution();
        execution.setId(31L);
        when(jobExecutionService.getSummaryById(31L)).thenReturn(execution);
        JobExecution runtimeReference = new JobExecution();
        runtimeReference.setId(31L);
        runtimeReference.setSubmitPayload("{\"jobName\":\"orders-debug\",\"alertChannelId\":12,\"alertRule\":\"FAILED\"}");
        when(jobExecutionService.getRuntimeReferenceById(31L)).thenReturn(runtimeReference);

        service.notifyStatusChange(job, "RUNNING", "FAILED", "flink-1");

        verify(notificationChannelService).sendAlert(
                eq(12L),
                contains("运行失败告警"),
                contains("作业名称: orders-debug"),
                eq("FLINK_JOB"),
                eq(99L),
                eq("orders-debug"), any());
    }

    @Test
    void fallsBackToCurrentAlertSettingsWhenOldVersionSnapshotHasNoAlertFields() throws Exception {
        Job job = job();
        job.setCurrentExecutionId(31L);
        job.setAlertChannelId(12L);
        job.setAlertRule("FAILED");

        JobExecution execution = new JobExecution();
        execution.setId(31L);
        execution.setVersionId(101L);
        when(jobExecutionService.getSummaryById(31L)).thenReturn(execution);

        JobVersion version = new JobVersion();
        version.setId(101L);
        version.setSnapshotJson("{\"jobName\":\"orders-v1\"}");
        when(jobVersionMapper.selectOne(any())).thenReturn(version);

        service.notifyStatusChange(job, "RUNNING", "FAILED", "flink-1");

        verify(notificationChannelService).sendAlert(
                eq(12L),
                contains("运行失败告警"),
                contains("作业名称: orders-v1"),
                eq("FLINK_JOB"),
                eq(99L),
                eq("orders-v1"), any());
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.NullSource
    @org.junit.jupiter.params.provider.ValueSource(strings = {"old-owner"})
    void mentionsOnlyRecipientsFromRunningVersion(String versionRecipients) throws Exception {
        Job job = job();
        job.setCurrentExecutionId(31L);
        job.setAlertChannelId(12L);
        job.setAlertRule("FAILED");
        job.setAlertRecipients("new-draft-owner");
        JobExecution execution = new JobExecution();
        execution.setId(31L); execution.setVersionId(101L);
        when(jobExecutionService.getSummaryById(31L)).thenReturn(execution);
        JobVersion version = new JobVersion();
        version.setSnapshotJson(new ObjectMapper().writeValueAsString(JobResponse.builder()
                .jobName("orders").jobType("SQL").alertChannelId(12L).alertRule("FAILED")
                .alertRecipients(versionRecipients).build()));
        when(jobVersionMapper.selectOne(any())).thenReturn(version);
        service.notifyStatusChange(job, "RUNNING", "FAILED", "flink-1");
        if (versionRecipients == null) {
            verify(notificationChannelService).sendAlert(eq(12L), any(), any(), eq("FLINK_JOB"), eq(99L), eq("orders"), org.mockito.ArgumentMatchers.isNull());
        } else {
            verify(notificationChannelService).sendAlert(eq(12L), any(), any(), eq("FLINK_JOB"), eq(99L), eq("orders"), eq("old-owner"));
        }
    }

    @Test
    void schedulerShellUsesExecutedSnapshotWhenAnotherVersionWasPublishedDuringTheRun() {
        Job current = job(); current.setJobType("SHELL"); current.setAlertRecipients("new-owner");
        Job snapshot = job(); snapshot.setJobType("SHELL"); snapshot.setAlertChannelId(12L);
        snapshot.setAlertRule("FAILED"); snapshot.setAlertRecipients("executed-version-owner");
        service.notifySchedulerShellStatusChange(current, "FAILED", "error", null, null, null, snapshot, null);
        verify(notificationChannelService).sendAlert(eq(12L), any(), any(), eq("SHELL_JOB"), eq(99L), any(), eq("executed-version-owner"));
        verify(jobVersionMapper, never()).selectOne(any());
    }

    @ParameterizedTest
    @CsvSource({"false", "true"})
    void missingOrUnreadableVersionNeverMentionsNewDraftRecipients(boolean invalidJson) {
        Job job = job(); job.setCurrentExecutionId(31L); job.setAlertChannelId(12L);
        job.setAlertRule("FAILED"); job.setAlertRecipients("new-draft-owner");
        JobExecution execution = new JobExecution(); execution.setId(31L); execution.setVersionId(101L);
        when(jobExecutionService.getSummaryById(31L)).thenReturn(execution);
        if (invalidJson) {
            JobVersion version = new JobVersion(); version.setSnapshotJson("invalid-json");
            when(jobVersionMapper.selectOne(any())).thenReturn(version);
        }
        service.notifyStatusChange(job, "RUNNING", "FAILED", "flink-1");
        verify(notificationChannelService).sendAlert(eq(12L), any(), any(), eq("FLINK_JOB"), eq(99L), any(), eq(""));
    }

    private static Job job() {
        Job job = new Job();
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
