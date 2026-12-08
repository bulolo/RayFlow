package com.rayflow.server.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rayflow.server.model.audit.AuditLogResourceLabels;
import com.rayflow.server.security.AuditLogRequestFilter;
import com.rayflow.server.util.ApiRoutePath;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.util.ContentCachingRequestWrapper;
import org.springframework.web.servlet.HandlerMapping;

import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

@Component
@RequiredArgsConstructor
public class AuditLogRequestDetails {
    public static final int MAX_SERIALIZED_LENGTH = 20 * 1024;
    private static final int MAX_VALUE_LENGTH = MAX_SERIALIZED_LENGTH;
    private static final int MAX_FIELDS = 30;
    private static final int MAX_DEPTH = 5;
    private static final Pattern ID_PATTERN = Pattern.compile("[0-9]+|[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}");
    private static final Pattern SENSITIVE_FIELD = Pattern.compile(
            "(?i).*(password|passwd|secret|credential|token|api[-_]?key|access[-_]?key|private[-_]?key|authorization|cookie|email|phone|mobile|telephone|id.?card).*"
    );
    private static final Pattern EMBEDDED_CREDENTIALS = Pattern.compile(
            "(?i)([a-z][a-z0-9+.-]*://)[^/@\\s:]+:[^/@\\s]+@"
    );
    private static final Pattern EMAIL_ADDRESS = Pattern.compile("(?i)[\\w.+-]+@[\\w.-]+\\.[A-Za-z]{2,}");
    private static final String INLINE_SECRET_KEY =
            "password|passwd|secret|credential|token|api[-_]?key|access[-_]?key|private[-_]?key|authorization|cookie|email|phone|mobile|telephone|address|id.?card";
    private static final Pattern KEY_VALUE_SECRET = Pattern.compile(
            "(?i)(^|[^a-z0-9])((?:" + INLINE_SECRET_KEY + ")[\\\"]?\\s*[:=]\\s*)(?:\\\"[^\\\"]*\\\"|'[^']*'|[^,;\\s}]+)"
    );
    private static final Pattern QUOTED_KEY_VALUE_SECRET = Pattern.compile(
            "(?i)(['\"](?:[a-z0-9]+[._-])*(?:" + INLINE_SECRET_KEY + ")['\"]\\s*[:=]\\s*)"
                    + "(?:'(?:''|[^'])*+'|\"(?:\"\"|[^\"])*+\")"
    );
    private static final Map<String, String> RESOURCE_LABELS = Map.ofEntries(
            Map.entry("jobs", AuditLogResourceLabels.JOB), Map.entry("starrocks", "StarRocks 资源"),
            Map.entry("data-sources", "数据源"), Map.entry("flink-monitoring", "Flink 监控"),
            Map.entry("flink", "Flink 资源"), Map.entry("fluss", "Fluss 资源"),
            Map.entry("auth", "账号认证"), Map.entry("notifications", "站内通知"),
            Map.entry("open", "开放 API"), Map.entry("workspace", "工作空间"),
            Map.entry("system", "系统配置"), Map.entry("object-storage", "对象存储"),
            Map.entry("lineage", "作业血缘"), Map.entry("savepoints", "保存点"),
            Map.entry("sql", "Flink SQL 作业"), Map.entry("sql-previews", "Flink SQL 调试"), Map.entry("clusters", "集群"),
            Map.entry("starrocks-deployment-jobs", "StarRocks 部署作业"),
            Map.entry("deployment-jobs", "部署作业"),
            Map.entry("debezium", "Debezium 资源"), Map.entry("debezium-cdc-jobs", "Debezium CDC 作业"),
            Map.entry("cdc-jobs", "Debezium CDC 作业"),
            Map.entry("scheduler", "工作流"), Map.entry("workflows", "工作流"),
            Map.entry("kafka", "Kafka 资源"), Map.entry("kafka-clusters", "Kafka 集群"),
            Map.entry("kafka-topics", "Kafka Topic"), Map.entry("paimon", "Paimon 资源"),
            Map.entry("variables", "环境变量"), Map.entry("members", "工作空间成员"),
            Map.entry("users", "工作空间成员"), Map.entry("roles", "工作空间角色"),
            Map.entry("connections", "连接"), Map.entry("runtimes", "Flink 运行时"),
            Map.entry("jar-resources", "Flink JAR 资源"), Map.entry("job-comparison-source", "作业差异对比配置"),
            Map.entry("notification-channels", "告警渠道"), Map.entry("server-connections", "服务器连接"),
            Map.entry("audit-logs", "审计日志"), Map.entry("open-api", "开放 API"),
            Map.entry("templates", "作业模板"), Map.entry("plugins", "插件"),
            Map.entry("image-registry", "镜像仓库"), Map.entry("model-provider", "模型提供商"),
            Map.entry("permissions", "工作空间权限"),
            Map.entry("executions", "工作流运行记录"), Map.entry("versions", "发布版本"),
            Map.entry("connectors", "Debezium 连接器"), Map.entry("catalogs", "Paimon Catalog"),
            Map.entry("topics", "Kafka Topic"), Map.entry("consumers", "Kafka 消费组"),
            Map.entry("databases", "数据库"), Map.entry("tables", "数据表"),
            Map.entry("objects", "数据对象"), Map.entry("udf", "Flink UDF"),
            Map.entry("alerts", "告警配置"), Map.entry("settings", "配置"));
    private static final Set<String> NAME_KEYS = Set.of(
            "name", "title", "key", "jobname", "workflowname", "connectorname", "topicname",
            "clustername", "connectionname", "variablename", "rolename", "pluginname", "pluginkey",
            "resourcename", "templatename", "jarname", "filename", "objectname", "databasename",
            "tablename", "membername", "username", "groupname", "channelname", "runtimename");
    private static final Set<String> ID_KEYS = Set.of("id", "jobid", "workflowid", "executionid", "versionid",
            "connectorid", "pluginid", "memberid", "userid", "roleid", "runtimeid", "connectionid");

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
                        values.add(isSensitiveField(key) ? "[已脱敏]" : safeValue(rawValues[i]));
                    }
                }
                params.set(key, values.size() == 1 ? values.get(0) : values);
            }
            details.put("parameters", params);
        }

        JsonNode body = parseBody(request);
        if (body != null && !body.isNull()) {
            details.put("body", sanitize(body, 0));
        } else if ((request.getContentLengthLong() > 0 || StringUtils.hasText(request.getContentType()))
                && parameters.isEmpty()) {
            details.put("body", bodyOmissionReason(request));
        }
        String parametersSummary = null;
        if (!details.isEmpty()) {
            try {
                parametersSummary = objectMapper.writeValueAsString(details);
                if (parametersSummary.length() > MAX_SERIALIZED_LENGTH) {
                    parametersSummary = "{\"note\":\"参数摘要过长，已省略\"}";
                }
            } catch (JsonProcessingException ignored) {
                parametersSummary = "{\"note\":\"参数摘要不可用\"}";
            }
        }

        String path = ApiRoutePath.requestPath(request);
        String[] segments = path.split("/");
        String[] route = ApiRoutePath.routePattern(request).split("/");
        String resourceType = null;
        String resourceId = null;
        for (int i = 0; i < route.length; i++) {
            String label = RESOURCE_LABELS.get(ApiRoutePath.resourceSegment(route[i]).toLowerCase(Locale.ROOT));
            if (label == null) continue;
            resourceType = label;
            resourceId = null;
            if (i + 1 < segments.length) {
                String candidate = ApiRoutePath.resourceSegment(segments[i + 1]);
                if (ID_PATTERN.matcher(candidate).matches()) resourceId = candidate;
            }
        }
        Map<String, String> pathVariables = pathVariables(request);
        if (resourceType == null) {
            resourceType = "API 资源";
            resourceId = findIdentifier(pathVariables);
        }
        resourceType = AuditLogResourceLabels.resolve(path, resourceType);
        String resourceName = null;
        if (AuditLogResourceLabels.JOB_GROUP.equals(resourceType) && body != null) {
            resourceName = path.endsWith(":move")
                    ? movedGroupName(body) : objectName(body.path("jobGroup").asText(null));
        } else if (AuditLogResourceLabels.JOB.equals(resourceType) && body != null) {
            if (path.equals("/api/jobs:import") || path.equals("/api/jobs:validate-import")) {
                JsonNode jobs = body.path("document").path("jobs");
                if (jobs.isArray() && !jobs.isEmpty()) {
                    resourceType = AuditLogResourceLabels.jobType(jobs.get(0).path("jobType").asText(null));
                    for (JsonNode job : jobs) {
                        if (!resourceType.equals(AuditLogResourceLabels.jobType(job.path("jobType").asText(null)))) {
                            resourceType = AuditLogResourceLabels.JOB;
                            break;
                        }
                    }
                    resourceName = jobs.size() == 1 ? objectName(jobs.get(0).path("jobName").asText(null)) : jobs.size() + " 个作业";
                }
            } else {
                resourceType = AuditLogResourceLabels.jobType(body.path("jobType").asText(null));
                resourceName = objectName(body.path("jobName").asText(null));
            }
        }
        if (resourceId == null && path.equals("/api/data-sources/draft:check")) {
            String[] ids = parameters.get("id");
            if (ids != null && ids.length == 1 && ids[0] != null && ids[0].matches("[0-9]{1,19}")) {
                resourceId = ids[0];
            }
        }
        if (!StringUtils.hasText(resourceName)) resourceName = findResourceName(body, 0);
        if (!StringUtils.hasText(resourceName)) resourceName = findNamedValue(pathVariables);
        if (!StringUtils.hasText(resourceName)) resourceName = findNamedParameter(parameters);
        return new Summary(parametersSummary, resourceType, resourceId, resourceName);
    }

    private static String movedGroupName(JsonNode body) {
        String source = objectName(body.path("sourceGroup").asText(null));
        JsonNode target = body.path("targetGroup");
        if (source == null || !target.isTextual()) return source;
        String destination = objectName(target.asText());
        return limit(source + " → " + (destination == null ? "根目录" : destination), 128);
    }

    private static String objectName(String value) {
        return StringUtils.hasText(value) ? limit(safeValue(value.trim()), 128) : null;
    }

    private static Map<String, String> pathVariables(HttpServletRequest request) {
        Object value = request.getAttribute(HandlerMapping.URI_TEMPLATE_VARIABLES_ATTRIBUTE);
        if (!(value instanceof Map<?, ?> variables)) return Map.of();
        Map<String, String> result = new LinkedHashMap<>();
        variables.forEach((key, item) -> {
            if (key != null && item != null) result.put(key.toString(), item.toString());
        });
        return result;
    }

    private static String findIdentifier(Map<String, String> values) {
        for (Map.Entry<String, String> entry : values.entrySet()) {
            if (ID_KEYS.contains(entry.getKey().toLowerCase(Locale.ROOT)) && StringUtils.hasText(entry.getValue())) {
                return limit(entry.getValue(), 128);
            }
        }
        return null;
    }

    private static String findNamedValue(Map<String, String> values) {
        for (Map.Entry<String, String> entry : values.entrySet()) {
            if (NAME_KEYS.contains(entry.getKey().toLowerCase(Locale.ROOT)) && StringUtils.hasText(entry.getValue())) {
                return limit(safeValue(entry.getValue().trim()), 128);
            }
        }
        return null;
    }

    private static String findNamedParameter(Map<String, String[]> values) {
        for (Map.Entry<String, String[]> entry : values.entrySet()) {
            if (!NAME_KEYS.contains(entry.getKey().toLowerCase(Locale.ROOT)) || entry.getValue() == null) continue;
            for (String value : entry.getValue()) {
                if (StringUtils.hasText(value)) return limit(safeValue(value.trim()), 128);
            }
        }
        return null;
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

    private Object sanitize(JsonNode node, int depth) {
        if (depth >= MAX_DEPTH) return "[层级过深，已省略]";
        if (node.isObject()) {
            Map<String, Object> object = new LinkedHashMap<>();
            Iterator<Map.Entry<String, JsonNode>> fields = node.fields();
            int count = 0;
            while (fields.hasNext() && count++ < MAX_FIELDS) {
                Map.Entry<String, JsonNode> field = fields.next();
                object.put(field.getKey(), isSensitiveField(field.getKey())
                        ? "[已脱敏]" : sanitize(field.getValue(), depth + 1));
            }
            if (fields.hasNext()) object.put("_more", "[其余字段已省略]");
            return object;
        }
        if (node.isArray()) {
            int size = Math.min(node.size(), 20);
            var values = new java.util.ArrayList<>(size + 1);
            for (int i = 0; i < size; i++) values.add(sanitize(node.get(i), depth + 1));
            if (node.size() > size) values.add("[其余项目已省略]");
            return values;
        }
        if (node.isTextual()) return safeValue(node.asText());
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
                    if (StringUtils.hasText(candidate)) return limit(safeValue(candidate.trim()), 128);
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

    private static String safeValue(String value) {
        return sanitizeText(value);
    }

    static String sanitizeText(String value) {
        if (value == null) return "";
        String sanitized = EMBEDDED_CREDENTIALS.matcher(value).replaceAll("$1[凭证已脱敏]@");
        sanitized = QUOTED_KEY_VALUE_SECRET.matcher(sanitized).replaceAll("$1[已脱敏]");
        sanitized = KEY_VALUE_SECRET.matcher(sanitized).replaceAll("$1$2[已脱敏]");
        sanitized = EMAIL_ADDRESS.matcher(sanitized).replaceAll("[邮箱已脱敏]");
        return limit(sanitized, MAX_VALUE_LENGTH);
    }

    private static boolean isSensitiveField(String key) {
        if (key == null) return false;
        String normalized = key.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
        return "address".equals(normalized) || normalized.endsWith("variables")
                || normalized.endsWith("variablevalue") || SENSITIVE_FIELD.matcher(normalized).matches();
    }

    private static String limit(String value, int maxLength) {
        if (value == null) return null;
        return value.length() <= maxLength ? value : value.substring(0, maxLength) + "…";
    }

    public record Summary(String parameters, String resourceType, String resourceId, String resourceName) {
    }
}
