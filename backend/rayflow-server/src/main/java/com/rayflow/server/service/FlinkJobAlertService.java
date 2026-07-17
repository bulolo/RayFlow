package com.rayflow.server.service;

import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.enums.FlinkJobStatus;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.Arrays;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

@Slf4j
@Service
@RequiredArgsConstructor
public class FlinkJobAlertService {

    private final NotificationChannelService notificationChannelService;

    public void notifyStatusChange(FlinkJob job, String previousStatus, String currentStatus, String flinkJobId) {
        notifyStatusChange(job, previousStatus, currentStatus, flinkJobId, null);
    }

    public void notifyStatusChange(FlinkJob job, String previousStatus, String currentStatus, String flinkJobId, String errorLog) {
        if (job == null || !isAlertStatus(currentStatus)) {
            return;
        }
        String eventName = eventName(currentStatus);
        String title = String.format("[RayFlow] Flink 作业%s", eventName);
        String content = buildContent(job, previousStatus, currentStatus, flinkJobId, errorLog);

        if (job.getAlertChannelId() != null) {
            if (!rules(job).contains(normalize(currentStatus))) {
                return;
            }
            try {
                notificationChannelService.sendAlert(
                        job.getAlertChannelId(),
                        title,
                        content,
                        "FLINK_JOB",
                        job.getId(),
                        job.getJobName());
            } catch (Exception e) {
                log.error("[FlinkJobAlertService] failed to send job alert: jobId={}, channelId={}, status={}, error={}",
                        job.getId(), job.getAlertChannelId(), currentStatus, e.getMessage());
            }
            return;
        }
    }

    private static Set<String> rules(FlinkJob job) {
        String alertRule = StringUtils.hasText(job.getAlertRule()) ? job.getAlertRule() : FlinkJobStatus.FAILED.value();
        return Arrays.stream(alertRule.split(","))
                .map(FlinkJobAlertService::normalize)
                .filter(StringUtils::hasText)
                .collect(Collectors.toSet());
    }

    private static boolean isAlertStatus(String status) {
        return FlinkJobStatus.FAILED.is(status)
                || FlinkJobStatus.CANCELED.is(status)
                || FlinkJobStatus.FINISHED.is(status);
    }

    private static String eventName(String status) {
        if (FlinkJobStatus.FAILED.is(status)) {
            return "运行失败告警";
        }
        if (FlinkJobStatus.CANCELED.is(status)) {
            return "作业取消通知";
        }
        if (FlinkJobStatus.FINISHED.is(status)) {
            return "运行完成通知";
        }
        return "状态变更通知";
    }

    private static String buildContent(FlinkJob job, String previousStatus, String currentStatus, String flinkJobId, String errorLog) {
        String content = String.format(
                "作业名称: %s\n" +
                "作业 ID: %d\n" +
                "Flink Job ID: %s\n" +
                "原状态: %s\n" +
                "新状态: %s",
                job.getJobName(),
                job.getId(),
                StringUtils.hasText(flinkJobId) ? flinkJobId : "未知",
                StringUtils.hasText(previousStatus) ? previousStatus : "未知",
                currentStatus
        );
        if (StringUtils.hasText(errorLog)) {
            content += "\n错误信息: " + abbreviate(errorLog.trim(), 1200);
        }
        return content;
    }

    private static String normalize(String value) {
        return value == null ? "" : value.trim().toUpperCase(Locale.ROOT);
    }

    private static String abbreviate(String value, int maxLength) {
        return value.length() <= maxLength ? value : value.substring(0, maxLength);
    }
}
