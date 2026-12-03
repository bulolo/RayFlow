package com.rayflow.server.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.NotificationChannel;
import com.rayflow.server.model.entity.NotificationRecord;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;
import java.util.Map;

@Slf4j
@Service
@RequiredArgsConstructor
public class NotificationDeliveryService {

    private final ObjectMapper objectMapper;
    private final NotificationRecordService notificationRecordService;

    public boolean sendTestMessage(NotificationChannel channel, Map<String, String> config) {
        String title = "通知渠道测试";
        String content = "这是一条通知渠道测试消息。";
        if ("inapp".equals(channel.getType())) {
            notificationRecordService.recordInApp(channel, title, content, "CHANNEL_TEST", channel.getId(), channel.getName());
            return true;
        }
        NotificationRecord record = notificationRecordService.createDeliveryRecord(channel, title, content, "PENDING", null, "CHANNEL_TEST", channel.getId(), channel.getName());
        String webhookUrl = config.get("webhook_url");
        if (!StringUtils.hasText(webhookUrl)) {
            notificationRecordService.markDeliveryFailed(record, "Webhook 地址不能为空");
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Webhook 地址不能为空");
        }

        try {
            String requestUrl = buildDingtalkUrl(channel.getType(), webhookUrl, config.get("secret"));
            String body = buildTestPayload(channel.getType());
            HttpResponse<String> response = postJson(requestUrl, body);
            validateDeliveryResponse(channel.getType(), response.statusCode(), response.body());
            notificationRecordService.markDeliverySucceeded(record);
            return true;
        } catch (Exception e) {
            notificationRecordService.markDeliveryFailed(record, e.getMessage());
            log.warn("Notification channel test failed: id={}, type={}", channel.getId(), channel.getType(), e);
            return false;
        }
    }

    public void sendNotification(NotificationChannel channel, Map<String, String> config, String title, String content,
                                 String sourceType, Long sourceId, String sourceName, String recipients) throws Exception {
        if ("inapp".equals(channel.getType())) {
            notificationRecordService.recordInApp(channel, title, content, sourceType, sourceId, sourceName);
            log.info("[InApp Notification] {}: {}", title, content);
            return;
        }
        NotificationRecord record = notificationRecordService.createDeliveryRecord(channel, title, content, "PENDING", null, sourceType, sourceId, sourceName);
        String webhookUrl = config.get("webhook_url");
        if (!StringUtils.hasText(webhookUrl)) {
            String error = "Webhook URL is empty for channel id=" + channel.getId();
            notificationRecordService.markDeliveryFailed(record, error);
            log.warn(error);
            return;
        }
        try {
            String requestUrl = buildDingtalkUrl(channel.getType(), webhookUrl, config.get("secret"));
            String body = buildPayload(channel.getType(), title, content, recipients);
            HttpResponse<String> response = postJson(requestUrl, body);
            validateDeliveryResponse(channel.getType(), response.statusCode(), response.body());
            notificationRecordService.markDeliverySucceeded(record);
        } catch (Exception e) {
            notificationRecordService.markDeliveryFailed(record, e.getMessage());
            throw e;
        }
    }

    void validateDeliveryResponse(String type, int statusCode, String body) throws Exception {
        if (statusCode < 200 || statusCode >= 300) {
            throw new NotificationDeliveryException("渠道返回 HTTP " + statusCode);
        }
        if ("webhook".equals(type)) return;
        var response = objectMapper.readTree(body);
        if (response != null) {
            for (String field : java.util.List.of("code", "errcode", "StatusCode")) {
                if (!response.has(field)) continue;
                if (response.path(field).asInt(-1) == 0) return;
                String message = response.path("errmsg").asText(response.path("msg")
                        .asText(response.path("StatusMessage").asText("未知错误")));
                throw new NotificationDeliveryException("渠道拒绝消息（" + response.path(field).asText() + "）：" + message);
            }
        }
        throw new NotificationDeliveryException("渠道响应缺少消息投递结果码");
    }

    private HttpResponse<String> postJson(String requestUrl, String body) throws Exception {
        HttpRequest request = HttpRequest.newBuilder(URI.create(requestUrl))
                .timeout(Duration.ofSeconds(5))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(body))
                .build();
        return HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.ofString());
    }

    private static class NotificationDeliveryException extends Exception {
        NotificationDeliveryException(String message) {
            super(message);
        }
    }

    String buildPayload(String type, String title, String content) throws JsonProcessingException {
        return buildPayload(type, title, content, null);
    }

    String buildPayload(String type, String title, String content, String recipients) throws JsonProcessingException {
        var ids = JobAlertRecipients.parse(recipients);
        String formattedContent = title + "\n" + content;
        String mentions = ids.stream().map(id -> switch (type) {
            case "feishu" -> "<at user_id=\"" + id + "\">" + id + "</at>";
            case "wecom" -> "<@" + id + ">";
            default -> "@" + id;
        }).collect(java.util.stream.Collectors.joining(" "));
        if (!mentions.isEmpty()) formattedContent += "\n" + mentions;
        Map<String, Object> payload;
        switch (type) {
            case "feishu" -> payload = Map.of(
                    "msg_type", "text",
                    "content", Map.of("text", formattedContent)
            );
            case "wecom" -> payload = Map.of(
                    "msgtype", "markdown",
                    "markdown", Map.of("content", buildWecomMarkdown(title, content) + (mentions.isEmpty() ? "" : "\n" + mentions))
            );
            case "dingtalk" -> payload = Map.of(
                    "msgtype", "text",
                    "text", Map.of("content", formattedContent)
            );
            case "webhook" -> payload = Map.of(
                    "title", title,
                    "message", content
            );
            default -> throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "暂不支持当前渠道类型: " + type);
        }
        if (!ids.isEmpty()) {
            payload = new java.util.LinkedHashMap<>(payload);
            if ("dingtalk".equals(type)) {
                payload.put("at", Map.of(
                        "atMobiles", ids.stream().filter(id -> id.matches("1[0-9]{10}")).toList(),
                        "atUserIds", ids.stream().filter(id -> !id.matches("1[0-9]{10}")).toList(),
                        "isAtAll", false));
            } else if ("webhook".equals(type)) {
                payload.put("mentions", ids);
            }
        }
        return objectMapper.writeValueAsString(payload);
    }

    private String buildWecomMarkdown(String title, String content) {
        WecomAlertStyle style = wecomAlertStyle(title);
        StringBuilder markdown = new StringBuilder()
                .append("### <font color=\"").append(style.color()).append("\">")
                .append(style.icon()).append(" ").append(title).append("</font>\n")
                .append("> **通知类型：** ").append(style.label()).append("\n");

        for (String line : content.split("\\R")) {
            if (!StringUtils.hasText(line)) {
                continue;
            }
            int separator = line.indexOf(':');
            if (separator < 0) {
                markdown.append("> ").append(line).append("\n");
                continue;
            }
            String label = line.substring(0, separator).trim();
            String value = line.substring(separator + 1).trim();
            if ("状态".equals(label)) {
                String statusColor = "成功".equals(value) ? "info" : "已取消".equals(value) ? "comment" : "warning";
                value = "<font color=\"" + statusColor + "\">**" + value + "**</font>";
            } else if ("执行结果".equals(label) || "失败原因".equals(label)) {
                value = "<font color=\"" + style.color() + "\">" + value + "</font>";
            }
            markdown.append("> **").append(label).append("：** ").append(value).append("\n");
        }
        return markdown.toString().stripTrailing();
    }

    private WecomAlertStyle wecomAlertStyle(String title) {
        if (title.contains("触发失败")) {
            return new WecomAlertStyle("comment", "🚫", "触发失败");
        }
        if (title.contains("运行失败")) {
            return new WecomAlertStyle("warning", "❌", "运行失败");
        }
        if (title.contains("自动重启")) {
            return new WecomAlertStyle("warning", "⚠️", "自动重启");
        }
        if (title.contains(JobAlertService.FLINK_RESTART_ALERT)) {
            return new WecomAlertStyle("warning", "⚠️", "Flink 作业重启");
        }
        if (title.contains(JobAlertService.POD_RESTART_ALERT)) {
            return new WecomAlertStyle("warning", "⚠️", "Pod 容器重启");
        }
        if (title.contains("内存超限")) {
            return new WecomAlertStyle("warning", "⚠️", "内存超限");
        }
        if (title.contains("取消")) {
            return new WecomAlertStyle("comment", "⏹", "运行取消");
        }
        if (title.contains("告警")) {
            return new WecomAlertStyle("warning", "⚠️", "告警");
        }
        if (title.contains("运行成功") || title.contains("运行完成")) {
            return new WecomAlertStyle("info", "✅", "运行成功");
        }
        return new WecomAlertStyle("comment", "ℹ️", "通知");
    }

    private record WecomAlertStyle(String color, String icon, String label) {
    }

    private String buildTestPayload(String type) throws JsonProcessingException {
        String content = "告警渠道测试成功";
        Map<String, Object> payload;
        switch (type) {
            case "feishu" -> payload = Map.of(
                    "msg_type", "text",
                    "content", Map.of("text", content)
            );
            case "wecom" -> payload = Map.of(
                    "msgtype", "markdown",
                    "markdown", Map.of("content", "### <font color=\"info\">✅ 告警渠道测试成功</font>\n> 企业微信 Markdown 消息发送正常")
            );
            case "dingtalk" -> payload = Map.of(
                    "msgtype", "text",
                    "text", Map.of("content", content)
            );
            case "webhook" -> payload = Map.of(
                    "title", "通知渠道测试",
                    "message", content
            );
            default -> throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "暂不支持当前渠道类型");
        }
        return objectMapper.writeValueAsString(payload);
    }

    private String buildDingtalkUrl(String type, String webhookUrl, String secret) {
        if (!"dingtalk".equals(type) || !StringUtils.hasText(secret)) {
            return webhookUrl;
        }
        try {
            long timestamp = System.currentTimeMillis();
            String stringToSign = timestamp + "\n" + secret;
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            String sign = URLEncoder.encode(
                    Base64.getEncoder().encodeToString(mac.doFinal(stringToSign.getBytes(StandardCharsets.UTF_8))),
                    StandardCharsets.UTF_8);
            String separator = webhookUrl.contains("?") ? "&" : "?";
            return webhookUrl + separator + "timestamp=" + timestamp + "&sign=" + sign;
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "钉钉签名生成失败");
        }
    }

}
