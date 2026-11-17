package com.rayflow.server.service;

import com.rayflow.server.model.entity.SchedulerExecution;
import com.rayflow.server.model.entity.SchedulerWorkflow;
import com.rayflow.server.model.entity.User;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.Set;
import java.util.stream.Collectors;

import static com.rayflow.server.model.enums.SchedulerConstants.ALERT_EVENT_CANCELED;
import static com.rayflow.server.model.enums.SchedulerConstants.ALERT_EVENT_FAILED;
import static com.rayflow.server.model.enums.SchedulerConstants.ALERT_EVENT_SUCCESS;
import static com.rayflow.server.model.enums.SchedulerConstants.ALERT_EVENT_TRIGGER_FAILED;
import static com.rayflow.server.model.enums.SchedulerConstants.ALERT_RULE_DEFAULT;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_CANCELED;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_FAILED;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_SUCCESS;

@Slf4j
@Service
@RequiredArgsConstructor
public class SchedulerWorkflowAlertService {

    private static final String SOURCE_TYPE = "SCHEDULER_WORKFLOW";
    private static final String SCHEDULE_ACTOR_NAME = "系统调度";

    private final NotificationChannelService notificationChannelService;
    private final UserService userService;
    private final AlertTimeFormatter alertTimeFormatter;

    public void notifyTerminalStatus(SchedulerWorkflow workflow, SchedulerExecution execution) {
        if (workflow == null || execution == null || workflow.getAlertChannelId() == null) {
            return;
        }
        String status = execution.getStatus();
        if (!isTerminalStatus(status)) {
            return;
        }
        if (!rules(workflow).contains(eventKey(status))) {
            return;
        }
        send(workflow, title(status), buildContent(workflow, execution));
    }

    public void notifyTriggerFailure(SchedulerWorkflow workflow, String message) {
        if (workflow == null || workflow.getAlertChannelId() == null) {
            return;
        }
        if (!rules(workflow).contains(ALERT_EVENT_TRIGGER_FAILED)) {
            return;
        }
        String content = String.format(
                "工作流名称: %s\n工作流 ID: %d\n触发类型: 定时调度\n触发人: %s\n状态: 失败\n失败原因: %s",
                workflow.getWorkflowName(),
                workflow.getId(),
                SCHEDULE_ACTOR_NAME,
                StringUtils.hasText(message) ? message : "未知错误");
        send(workflow, "[任务调度] 工作流触发失败告警", content);
    }

    private void send(SchedulerWorkflow workflow, String title, String content) {
        try {
            notificationChannelService.sendAlert(
                    workflow.getAlertChannelId(),
                    title,
                    content,
                    SOURCE_TYPE,
                    workflow.getId(),
                    workflow.getWorkflowName());
        } catch (Exception e) {
            log.warn("Failed to send scheduler workflow alert: workflowId={}, channelId={}, error={}",
                    workflow.getId(), workflow.getAlertChannelId(), e.getMessage());
        }
    }

    private static String title(String status) {
        if (EXECUTION_STATUS_SUCCESS.equals(status)) {
            return "[任务调度] 工作流运行成功通知";
        }
        if (EXECUTION_STATUS_CANCELED.equals(status)) {
            return "[任务调度] 工作流运行取消通知";
        }
        return "[任务调度] 工作流运行失败告警";
    }

    private static String eventKey(String status) {
        if (EXECUTION_STATUS_SUCCESS.equals(status)) {
            return ALERT_EVENT_SUCCESS;
        }
        if (EXECUTION_STATUS_CANCELED.equals(status)) {
            return ALERT_EVENT_CANCELED;
        }
        return ALERT_EVENT_FAILED;
    }

    private static Set<String> rules(SchedulerWorkflow workflow) {
        String alertRule = StringUtils.hasText(workflow.getAlertRule()) ? workflow.getAlertRule() : ALERT_RULE_DEFAULT;
        return Arrays.stream(alertRule.split(","))
                .map(String::trim)
                .filter(StringUtils::hasText)
                .map(String::toUpperCase)
                .collect(Collectors.toSet());
    }

    private String buildContent(SchedulerWorkflow workflow, SchedulerExecution execution) {
        String resultLabel = EXECUTION_STATUS_CANCELED.equals(execution.getStatus()) ? "取消原因" : "执行结果";
        return String.format(
                "工作流名称: %s\n工作流 ID: %d\n运行实例 ID: %d\n触发类型: %s\n触发人: %s\n状态: %s\n开始时间: %s\n结束时间: %s\n运行耗时: %s\n%s: %s",
                workflow.getWorkflowName(),
                workflow.getId(),
                execution.getId(),
                triggerLabel(execution.getTriggerType()),
                triggerActorName(execution),
                statusLabel(execution.getStatus()),
                formatTime(execution.getStartedAt()),
                formatTime(execution.getFinishedAt()),
                formatDuration(execution.getStartedAt(), execution.getFinishedAt()),
                resultLabel,
                resultMessage(execution.getStatus(), execution.getMessage()));
    }

    private String actorName(Long userId) {
        if (userId == null) {
            return "未知";
        }
        User user = userService.getById(userId);
        if (user == null) {
            return "用户 #" + userId;
        }
        if (StringUtils.hasText(user.getNickname())) {
            return user.getNickname();
        }
        if (StringUtils.hasText(user.getUsername())) {
            return user.getUsername();
        }
        return "用户 #" + userId;
    }

    private String triggerActorName(SchedulerExecution execution) {
        if ("SCHEDULE".equalsIgnoreCase(execution.getTriggerType())) {
            return SCHEDULE_ACTOR_NAME;
        }
        return actorName(execution.getCreatedBy());
    }

    private static String resultMessage(String status, String message) {
        if (!StringUtils.hasText(message)) {
            return "无";
        }
        String trimmed = message.trim();
        if (EXECUTION_STATUS_SUCCESS.equals(status) && trimmed.startsWith("工作流运行成功，")) {
            return trimmed.substring("工作流运行成功，".length());
        }
        if (EXECUTION_STATUS_CANCELED.equals(status)) {
            if (trimmed.startsWith("用户取消运行：")) return trimmed.substring("用户取消运行：".length()).trim();
            if (trimmed.equals("用户取消运行")) return "未填写";
            if (trimmed.startsWith("工作流运行")) return trimmed.replaceFirst("^工作流运行", "运行");
        }
        return trimmed;
    }

    private static String statusLabel(String status) {
        if (EXECUTION_STATUS_SUCCESS.equals(status)) {
            return "成功";
        }
        if (EXECUTION_STATUS_CANCELED.equals(status)) {
            return "已取消";
        }
        return "失败";
    }

    private static String triggerLabel(String triggerType) {
        if ("SCHEDULE".equalsIgnoreCase(triggerType)) {
            return "定时调度";
        }
        if ("MANUAL".equalsIgnoreCase(triggerType)) {
            return "手动触发";
        }
        return StringUtils.hasText(triggerType) ? triggerType : "未知";
    }

    private String formatTime(LocalDateTime time) {
        return alertTimeFormatter.format(time);
    }

    private static String formatDuration(LocalDateTime startedAt, LocalDateTime finishedAt) {
        if (startedAt == null || finishedAt == null || finishedAt.isBefore(startedAt)) {
            return "-";
        }
        long seconds = Duration.between(startedAt, finishedAt).getSeconds();
        if (seconds < 60) {
            return seconds + " 秒";
        }
        long minutes = seconds / 60;
        long remainingSeconds = seconds % 60;
        return remainingSeconds == 0 ? minutes + " 分钟" : minutes + " 分 " + remainingSeconds + " 秒";
    }

    private static boolean isTerminalStatus(String status) {
        return EXECUTION_STATUS_SUCCESS.equals(status)
                || EXECUTION_STATUS_FAILED.equals(status)
                || EXECUTION_STATUS_CANCELED.equals(status);
    }
}
