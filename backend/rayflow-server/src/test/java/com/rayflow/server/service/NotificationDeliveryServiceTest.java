package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.model.entity.NotificationChannel;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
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
        assertWecomStyle("[Flink作业] Flink 作业重启告警", "新状态: RESTARTING", "warning", "⚠️", "Flink 作业重启");
        assertWecomStyle("[Flink作业] Kubernetes Pod 容器重启告警", "新状态: RUNNING", "warning", "⚠️", "Pod 容器重启");
        assertWecomStyle("[Flink作业] 运行完成通知", "新状态: FINISHED", "info", "✅", "运行成功");
    }

    @Test
    void stylesRecoveredJobManagerOomAsWarning() throws Exception {
        String title = "[Flink作业] JobManager 内存超限告警";
        String content = "原状态: RUNNING\n新状态: RUNNING\n错误信息: JobManager Pod 被 OOMKilled。";
        var payload = new ObjectMapper().readTree(service.buildPayload("wecom", title, content));
        String markdown = payload.path("markdown").path("content").asText();

        assertTrue(markdown.contains("### <font color=\"warning\">⚠️ " + title + "</font>"));
        assertTrue(markdown.contains("> **通知类型：** 内存超限"));
        assertTrue(markdown.contains("> **新状态：** RUNNING"));
        assertFalse(markdown.contains("运行成功"));
    }

    @Test
    void usesNeutralOrWarningStyleForUnrecognizedTitles() throws Exception {
        assertWecomStyle("[Flink作业] Checkpoint 延迟告警", "新状态: RUNNING", "warning", "⚠️", "告警");
        assertWecomStyle("[Flink作业] 状态变更通知", "新状态: RUNNING", "comment", "ℹ️", "通知");
    }

    @Test
    void mentionsRecipientsUsingEachProvidersPayload() throws Exception {
        ObjectMapper mapper = new ObjectMapper();
        var feishu = mapper.readTree(service.buildPayload("feishu", "失败", "内容", "ou_one,ou_two"));
        assertTrue(feishu.path("content").path("text").asText().contains("<at user_id=\"ou_one\">"));
        assertTrue(feishu.path("content").path("text").asText().contains("<at user_id=\"ou_two\">"));
        var wecom = mapper.readTree(service.buildPayload("wecom", "失败", "内容", "zhangsan,lisi"));
        assertEquals("markdown", wecom.path("msgtype").asText());
        assertTrue(wecom.path("markdown").path("content").asText().contains("<@zhangsan> <@lisi>"));
        var dingtalk = mapper.readTree(service.buildPayload("dingtalk", "失败", "内容", "13800000000,staff-id"));
        assertEquals("13800000000", dingtalk.path("at").path("atMobiles").get(0).asText());
        assertEquals("staff-id", dingtalk.path("at").path("atUserIds").get(0).asText());
        assertTrue(dingtalk.path("text").path("content").asText().contains("@13800000000 @staff-id"));
        assertTrue(!dingtalk.path("at").path("isAtAll").asBoolean());
        var webhook = mapper.readTree(service.buildPayload("webhook", "失败", "内容", "owner"));
        assertEquals("owner", webhook.path("mentions").get(0).asText());
        assertTrue(!mapper.readTree(service.buildPayload("dingtalk", "失败", "内容")).has("at"));
    }

    @Test
    void checksProviderResultCodesEvenWhenHttpStatusIsSuccessful() throws Exception {
        service.validateDeliveryResponse("wecom", 200, "{\"errcode\":0}");
        service.validateDeliveryResponse("feishu", 200, "{\"code\":0}");
        service.validateDeliveryResponse("feishu", 200, "{\"StatusCode\":0}");
        service.validateDeliveryResponse("webhook", 204, "");
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> service.validateDeliveryResponse(
                "dingtalk", 200, "{\"errcode\":40035,\"errmsg\":\"invalid user\"}"))
                .hasMessageContaining("invalid user");
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> service.validateDeliveryResponse("wecom", 200, "{}"))
                .hasMessageContaining("结果码");
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> service.validateDeliveryResponse("webhook", 500, ""))
                .hasMessageContaining("HTTP 500");
    }

    private void assertWecomStyle(String title, String content, String color, String icon, String label) throws Exception {
        String payload = service.buildPayload("wecom", title, content);
        Map<?, ?> json = new ObjectMapper().readValue(payload, Map.class);
        String markdown = String.valueOf(((Map<?, ?>) json.get("markdown")).get("content"));
        assertTrue(markdown.contains("### <font color=\"" + color + "\">" + icon));
        assertTrue(markdown.contains("> **通知类型：** " + label));
    }
}
