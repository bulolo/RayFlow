package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.model.entity.NotificationChannel;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

class NotificationDeliveryServiceTest {

    private final NotificationRecordService notificationRecordService = mock(NotificationRecordService.class);
    private final NotificationDeliveryService service = new NotificationDeliveryService(new ObjectMapper(), notificationRecordService);

    @Test
    void testMessageRecordsChannelTestSourceForInAppChannel() {
        NotificationChannel channel = new NotificationChannel();
        channel.setId(12L);
        channel.setName("站内通知");
        channel.setType("inapp");

        service.sendTestMessage(channel, Map.of());

        verify(notificationRecordService).recordInApp(
                eq(channel),
                contains("通知渠道测试"),
                contains("测试消息"),
                eq("CHANNEL_TEST"),
                eq(12L),
                eq("站内通知"));
    }

    @Test
    void buildsWecomWorkflowAlertAsMarkdown() throws Exception {
        String payload = service.buildPayload(
                "wecom",
                "[任务调度] 工作流运行成功通知",
                "工作流名称: learning-paimon-ods-dwd-dws\n状态: 成功\n运行耗时: 35 秒\n执行结果: 所有节点执行完成");

        Map<?, ?> json = new ObjectMapper().readValue(payload, Map.class);
        assertEquals("markdown", json.get("msgtype"));
        String markdown = String.valueOf(((Map<?, ?>) json.get("markdown")).get("content"));
        assertTrue(markdown.contains("### <font color=\"info\">✅ [任务调度] 工作流运行成功通知</font>"));
        assertTrue(markdown.contains("> **通知类型：** 运行成功"));
        assertTrue(markdown.contains("> **工作流名称：** learning-paimon-ods-dwd-dws"));
        assertTrue(markdown.contains("> **状态：** <font color=\"info\">**成功**</font>"));
        assertTrue(markdown.contains("> **运行耗时：** 35 秒"));
        assertTrue(markdown.contains("> **执行结果：** <font color=\"info\">所有节点执行完成</font>"));
    }

    @Test
    void distinguishesAllWecomWorkflowAlertTypes() throws Exception {
        assertWecomStyle("[任务调度] 工作流运行成功通知", "状态: 成功", "info", "✅", "运行成功");
        assertWecomStyle("[任务调度] 工作流运行失败告警", "状态: 失败", "warning", "❌", "运行失败");
        assertWecomStyle("[任务调度] 工作流运行取消通知", "状态: 已取消", "comment", "⏹", "运行取消");
        assertWecomStyle("[任务调度] 工作流触发失败告警", "状态: 失败", "comment", "🚫", "触发失败");
        assertWecomStyle("[Flink作业] 自动重启告警", "新状态: RESTARTING", "warning", "⚠️", "自动重启");
    }

    private void assertWecomStyle(String title, String content, String color, String icon, String label) throws Exception {
        String payload = service.buildPayload("wecom", title, content);
        Map<?, ?> json = new ObjectMapper().readValue(payload, Map.class);
        String markdown = String.valueOf(((Map<?, ?>) json.get("markdown")).get("content"));
        assertTrue(markdown.contains("### <font color=\"" + color + "\">" + icon));
        assertTrue(markdown.contains("> **通知类型：** " + label));
    }
}
