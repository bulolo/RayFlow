package com.rayflow.server.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rayflow.server.security.AuditLogRequestFilter;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.util.ContentCachingRequestWrapper;

import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Component
@RequiredArgsConstructor
public class AuditLogRequestDetails {
    private static final int MAX_SUMMARY_LENGTH = 4000;
    private static final int MAX_VALUE_LENGTH = 240;
    private static final int MAX_FIELDS = 30;
    private static final int MAX_DEPTH = 5;
    private static final Set<String> CONTENT_KEYS = Set.of(
            "content", "sql", "sqltext", "sqlcontent", "query", "statement", "statementtext",
            "script", "scriptcontent", "source", "sourcecode", "privatekey", "certificate");
    private static final Set<String> SECRET_TERMINAL_TOKENS = Set.of(
            "password", "passwd", "pass", "token", "secret", "credential", "authorization",
            "cookie", "value", "url", "uri", "email", "phone", "mobile", "telephone");
    private static final Set<String> KEY_PREFIX_TOKENS = Set.of("api", "access", "private");
    private static final Set<String> PERSONAL_ADDRESS_PREFIXES = Set.of(
            "home", "shipping", "mailing", "billing", "contact");
    private static final Pattern ID_PATTERN = Pattern.compile("^([0-9]+|[0-9a-fA-F]{8}-[0-9a-fA-F-]{27,})");
    private static final Map<String, String> RESOURCE_LABELS = Map.ofEntries(
            Map.entry("jobs", "Flink 作业"), Map.entry("starrocks", "StarRocks 资源"),
            Map.entry("starrocks-deployment-jobs", "StarRocks 部署作业"),
            Map.entry("deployment-jobs", "部署作业"),
            Map.entry("debezium", "Debezium 资源"), Map.entry("debezium-cdc-jobs", "Debezium CDC 作业"),
            Map.entry("cdc-jobs", "Debezium CDC 作业"),
            Map.entry("scheduler", "工作流"), Map.entry("workflows", "工作流"),
            Map.entry("kafka", "Kafka 资源"), Map.entry("kafka-clusters", "Kafka 集群"),
            Map.entry("kafka-topics", "Kafka Topic"), Map.entry("paimon", "Paimon 资源"),
            Map.entry("variables", "环境变量"), Map.entry("members", "工作空间成员"),
            Map.entry("roles", "工作空间角色"), Map.entry("connections", "连接"));
    private static final Set<String> NAME_KEYS = Set.of(
            "name", "jobname", "workflowname", "connectorname", "topicname", "clustername",
            "connectionname", "variablename", "rolename");

    private final ObjectMapper objectMapper;

    public Summary summarize(HttpServletRequest request) {
        Map<String, Object> details = new LinkedHashMap<>();
        Map<String, String[]> parameters;
        try {
            parameters = request.getParameterMap();
            if (parameters == null) parameters = Map.of();
        } catch (RuntimeException ignored) {
            parameters = Map.of();
            details.put("parameters", "[请求参数解析失败，未记录]");
        }
        if (!parameters.isEmpty()) {
            ObjectNode params = objectMapper.createObjectNode();
            int count = 0;
            for (Map.Entry<String, String[]> entry : parameters.entrySet()) {
                if (count++ >= MAX_FIELDS) {
                    params.put("_more", "[其余参数已省略]");
                    break;
                }
                String key = entry.getKey();
                ArrayNode values = objectMapper.createArrayNode();
                String[] rawValues = entry.getValue();
                if (rawValues != null) {
                    for (int i = 0; i < Math.min(rawValues.length, 10); i++) {
                        values.add(safeValue(key, rawValues[i]));
                    }
                }
                params.set(key, values.size() == 1 ? values.get(0) : values);
            }
            details.put("parameters", params);
        }

        JsonNode body = parseBody(request);
        if (body != null && !body.isNull()) {
            details.put("body", sanitize(body, null, 0));
        } else if ((request.getContentLengthLong() > 0 || StringUtils.hasText(request.getContentType()))
                && parameters.isEmpty()) {
            details.put("body", bodyOmissionReason(request));
        }
        String parametersSummary = null;
        if (!details.isEmpty()) {
            try {
                parametersSummary = objectMapper.writeValueAsString(details);
                if (parametersSummary.length() > MAX_SUMMARY_LENGTH) {
                    parametersSummary = "{\"note\":\"参数摘要过长，已省略\"}";
                }
            } catch (JsonProcessingException ignored) {
                parametersSummary = "{\"note\":\"参数摘要不可用\"}";
            }
        }

        String path = request.getRequestURI().substring(request.getContextPath().length());
        String[] segments = path.split("/");
        String resourceType = null;
        String resourceId = null;
        for (int i = 0; i < segments.length; i++) {
            String label = RESOURCE_LABELS.get(segments[i].toLowerCase(Locale.ROOT));
            if (label == null) continue;
            resourceType = label;
            if (i + 1 < segments.length) {
                Matcher matcher = ID_PATTERN.matcher(segments[i + 1]);
                if (matcher.find()) resourceId = matcher.group(1);
            }
        }
        String resourceName = findResourceName(body, 0);
        return new Summary(parametersSummary, resourceType, resourceId, resourceName);
    }

    private JsonNode parseBody(HttpServletRequest request) {
        Object cachedRequest = request.getAttribute(AuditLogRequestFilter.CACHED_REQUEST_ATTRIBUTE);
        ContentCachingRequestWrapper wrapper = cachedRequest instanceof ContentCachingRequestWrapper cached
                ? cached
                : request instanceof ContentCachingRequestWrapper direct ? direct : null;
        if (wrapper == null) return null;
        String contentType = request.getContentType();
        if (!StringUtils.hasText(contentType) || !contentType.toLowerCase(Locale.ROOT).contains("json")) return null;
        byte[] content = wrapper.getContentAsByteArray();
        if (content.length == 0 || content.length >= AuditLogRequestFilter.MAX_CACHED_BODY_BYTES) return null;
        try {
            Charset charset = StringUtils.hasText(request.getCharacterEncoding())
                    ? Charset.forName(request.getCharacterEncoding()) : StandardCharsets.UTF_8;
            return objectMapper.readTree(new String(content, charset));
        } catch (Exception ignored) {
            return null;
        }
    }

    private Object sanitize(JsonNode node, String key, int depth) {
        if (key != null && isSensitiveKey(key)) return "[已脱敏]";
        if (key != null && CONTENT_KEYS.contains(key.replaceAll("[^A-Za-z]", "").toLowerCase(Locale.ROOT))) {
            return "[内容未记录]";
        }
        if (depth >= MAX_DEPTH) return "[层级过深，已省略]";
        if (node.isObject()) {
            Map<String, Object> object = new LinkedHashMap<>();
            Iterator<Map.Entry<String, JsonNode>> fields = node.fields();
            int count = 0;
            while (fields.hasNext() && count++ < MAX_FIELDS) {
                Map.Entry<String, JsonNode> field = fields.next();
                object.put(field.getKey(), sanitize(field.getValue(), field.getKey(), depth + 1));
            }
            if (fields.hasNext()) object.put("_more", "[其余字段已省略]");
            return object;
        }
        if (node.isArray()) {
            int size = Math.min(node.size(), 20);
            var values = new java.util.ArrayList<>(size + 1);
            for (int i = 0; i < size; i++) values.add(sanitize(node.get(i), key, depth + 1));
            if (node.size() > size) values.add("[其余项目已省略]");
            return values;
        }
        if (node.isTextual()) return safeValue(key, node.asText());
        if (node.isNumber()) return node.numberValue();
        if (node.isBoolean()) return node.asBoolean();
        return null;
    }

    private String bodyOmissionReason(HttpServletRequest request) {
        String contentType = request.getContentType();
        if (!StringUtils.hasText(contentType) || !contentType.toLowerCase(Locale.ROOT).contains("json")) {
            return "[请求体不是 JSON，未记录；表单字段请查看 parameters]";
        }
        if (request.getContentLengthLong() >= AuditLogRequestFilter.MAX_CACHED_BODY_BYTES) {
            return "[请求体超过 16 KiB 采集上限，未记录]";
        }
        Object cachedRequest = request.getAttribute(AuditLogRequestFilter.CACHED_REQUEST_ATTRIBUTE);
        ContentCachingRequestWrapper wrapper = cachedRequest instanceof ContentCachingRequestWrapper cached
                ? cached
                : request instanceof ContentCachingRequestWrapper direct ? direct : null;
        if (wrapper == null || wrapper.getContentAsByteArray().length == 0) {
            return "[请求体未被应用读取或未缓存，无法记录]";
        }
        if (wrapper.getContentAsByteArray().length >= AuditLogRequestFilter.MAX_CACHED_BODY_BYTES) {
            return "[请求体超过 16 KiB 采集上限，未记录]";
        }
        return "[JSON 请求体无法解析，未记录]";
    }

    private String findResourceName(JsonNode node, int depth) {
        if (node == null || node.isNull() || node.isValueNode() || depth >= MAX_DEPTH) return null;
        if (node.isObject()) {
            Iterator<Map.Entry<String, JsonNode>> fields = node.fields();
            while (fields.hasNext()) {
                Map.Entry<String, JsonNode> field = fields.next();
                if (NAME_KEYS.contains(field.getKey().toLowerCase(Locale.ROOT)) && field.getValue().isTextual()) {
                    String candidate = field.getValue().asText();
                    if (StringUtils.hasText(candidate)) return limit(candidate.trim(), 128);
                }
                String nested = findResourceName(field.getValue(), depth + 1);
                if (nested != null) return nested;
            }
        } else if (node.isArray()) {
            for (JsonNode child : node) {
                String nested = findResourceName(child, depth + 1);
                if (nested != null) return nested;
            }
        }
        return null;
    }

    private static String safeValue(String key, String value) {
        if (key != null && isSensitiveKey(key)) return "[已脱敏]";
        if (key != null && CONTENT_KEYS.contains(key.replaceAll("[^A-Za-z]", "").toLowerCase(Locale.ROOT))) {
            return "[内容未记录]";
        }
        if (value == null) return "";
        return limit(value, MAX_VALUE_LENGTH);
    }

    private static boolean isSensitiveKey(String key) {
        String[] tokens = key.replaceAll("([a-z0-9])([A-Z])", "$1 $2")
                .toLowerCase(Locale.ROOT).split("[^a-z0-9]+");
        if (tokens.length == 0) return false;
        String last = tokens[tokens.length - 1];
        String normalized = String.join("", tokens);
        if (SECRET_TERMINAL_TOKENS.contains(last)) {
            return true;
        }
        if (last.equals("key")) {
            return tokens.length == 1 || KEY_PREFIX_TOKENS.contains(tokens[tokens.length - 2]);
        }
        if (last.equals("string") && tokens.length > 1 && tokens[tokens.length - 2].equals("connection")) return true;
        if (last.equals("url") && tokens.length > 1 && tokens[tokens.length - 2].equals("jdbc")) return true;
        if (last.equals("card") && tokens.length > 1 && tokens[tokens.length - 2].equals("id")) return true;
        if (last.equals("address")) {
            return tokens.length == 1 || (tokens.length > 1
                    && PERSONAL_ADDRESS_PREFIXES.contains(tokens[tokens.length - 2]));
        }
        return normalized.equals("idcard");
    }

    private static String limit(String value, int maxLength) {
        if (value == null) return null;
        return value.length() <= maxLength ? value : value.substring(0, maxLength) + "…";
    }

    public record Summary(String parameters, String resourceType, String resourceId, String resourceName) {
    }
}
