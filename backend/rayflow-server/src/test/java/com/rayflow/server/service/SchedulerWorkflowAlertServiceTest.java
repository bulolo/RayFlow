package com.rayflow.server.service;

import com.rayflow.server.config.properties.RayflowCoreProperties;
import com.rayflow.server.model.entity.SchedulerExecution;
import com.rayflow.server.model.entity.SchedulerWorkflow;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.LocalDateTime;

import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_SUCCESS;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

class SchedulerWorkflowAlertServiceTest {

    @Test
    void skipsSuccessNotificationByDefault() {
        NotificationChannelService notificationChannelService = mock(NotificationChannelService.class);
        UserService userService = mock(UserService.class);
        SchedulerWorkflowAlertService service = new SchedulerWorkflowAlertService(notificationChannelService, userService,
                new AlertTimeFormatter(new RayflowCoreProperties("Asia/Shanghai", null, null, null, null)));
        SchedulerWorkflow workflow = workflow();
        workflow.setAlertRule(null);
        SchedulerExecution execution = new SchedulerExecution();
        execution.setId(38L);
        execution.setStatus(EXECUTION_STATUS_SUCCESS);

        service.notifyTerminalStatus(workflow, execution);

        verify(notificationChannelService, never()).sendAlert(
                org.mockito.ArgumentMatchers.anyLong(),
                org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.anyLong(),
                org.mockito.ArgumentMatchers.anyString());
    }

    @Test
    void sendsConciseSuccessNotification() {
        NotificationChannelService notificationChannelService = mock(NotificationChannelService.class);
        UserService userService = mock(UserService.class);
        SchedulerWorkflowAlertService service = new SchedulerWorkflowAlertService(notificationChannelService, userService,
                new AlertTimeFormatter(new RayflowCoreProperties("Asia/Shanghai", null, null, null, null)));
        SchedulerWorkflow workflow = workflow();
        SchedulerExecution execution = new SchedulerExecution();
        execution.setId(38L);
        execution.setCreatedBy(7L);
        execution.setStatus(EXECUTION_STATUS_SUCCESS);
        execution.setTriggerType("SCHEDULE");
        execution.setStartedAt(LocalDateTime.of(2026, 7, 20, 1, 56, 27));
        execution.setFinishedAt(LocalDateTime.of(2026, 7, 20, 1, 57, 35));
        execution.setMessage("工作流运行成功，所有节点已按依赖完成");

        service.notifyTerminalStatus(workflow, execution);

        ArgumentCaptor<String> titleCaptor = ArgumentCaptor.forClass(String.class);
        ArgumentCaptor<String> contentCaptor = ArgumentCaptor.forClass(String.class);
        verify(notificationChannelService).sendAlert(
                org.mockito.ArgumentMatchers.eq(9L),
                titleCaptor.capture(),
                contentCaptor.capture(),
                org.mockito.ArgumentMatchers.eq("SCHEDULER_WORKFLOW"),
                org.mockito.ArgumentMatchers.eq(1L),
                org.mockito.ArgumentMatchers.eq("learning-paimon-ods-dwd-dws"));
        assertEquals("[任务调度] 工作流运行成功通知", titleCaptor.getValue());
        assertTrue(contentCaptor.getValue().contains("运行实例 ID: 38"));
        assertTrue(contentCaptor.getValue().contains("触发类型: 定时调度"));
        assertTrue(contentCaptor.getValue().contains("触发人: 用户 #7"));
        assertTrue(contentCaptor.getValue().contains("开始时间: 2026-07-20 09:56:27 +08:00 [Asia/Shanghai]"));
        assertTrue(contentCaptor.getValue().contains("结束时间: 2026-07-20 09:57:35 +08:00 [Asia/Shanghai]"));
        assertTrue(contentCaptor.getValue().contains("运行耗时: 1 分 8 秒"));
        assertTrue(contentCaptor.getValue().contains("执行结果: 所有节点已按依赖完成"));
    }

    private static SchedulerWorkflow workflow() {
        SchedulerWorkflow workflow = new SchedulerWorkflow();
        workflow.setId(1L);
        workflow.setWorkflowName("learning-paimon-ods-dwd-dws");
        workflow.setAlertChannelId(9L);
        workflow.setAlertRule("SUCCESS,FAILED,CANCELED,TRIGGER_FAILED");
        return workflow;
    }
}
