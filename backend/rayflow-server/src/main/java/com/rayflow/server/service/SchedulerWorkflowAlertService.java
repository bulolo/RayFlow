package com.rayflow.server.service;

import com.rayflow.server.model.entity.SchedulerExecution;
import com.rayflow.server.model.entity.SchedulerWorkflow;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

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

    private final NotificationChannelService notificationChannelService;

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
                "工作流名称: %s\n工作流 ID: %d\n触发类型: SCHEDULE\n状态: FAILED\n失败原因: %s",
                workflow.getWorkflowName(),
                workflow.getId(),
                StringUtils.hasText(message) ? message : "未知错误");
        send(workflow, "[RayFlow] 调度工作流触发失败告警", content);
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
            return "[RayFlow] 调度工作流运行完成通知";
        }
        if (EXECUTION_STATUS_CANCELED.equals(status)) {
            return "[RayFlow] 调度工作流取消通知";
        }
        return "[RayFlow] 调度工作流运行失败告警";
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

    private static String buildContent(SchedulerWorkflow workflow, SchedulerExecution execution) {
        return String.format(
                "工作流名称: %s\n工作流 ID: %d\n运行实例 ID: %d\n触发类型: %s\n状态: %s\n开始时间: %s\n结束时间: %s\n结果: %s",
                workflow.getWorkflowName(),
                workflow.getId(),
                execution.getId(),
                execution.getTriggerType(),
                execution.getStatus(),
                execution.getStartedAt(),
                execution.getFinishedAt(),
                StringUtils.hasText(execution.getMessage()) ? execution.getMessage() : "无");
    }

    private static boolean isTerminalStatus(String status) {
        return EXECUTION_STATUS_SUCCESS.equals(status)
                || EXECUTION_STATUS_FAILED.equals(status)
                || EXECUTION_STATUS_CANCELED.equals(status);
    }
}
