package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.FlinkMonitoringConfigMapper;
import com.rayflow.server.model.entity.FlinkMonitoringConfig;
import com.rayflow.server.model.request.resource.FlinkMonitoringConfigRequest;
import com.rayflow.server.model.response.resource.FlinkMonitoringConfigResponse;
import com.rayflow.server.security.SecretCipher;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;

@Service
@RequiredArgsConstructor
public class FlinkMonitoringService {
    private static final HttpClient HTTP_CLIENT = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .build();

    private final FlinkMonitoringConfigMapper mapper;
    private final TenantAccessService tenantAccessService;
    private final BuiltinPluginService builtinPluginService;
    private final SecretCipher secretCipher;
    private final ObjectMapper objectMapper;

    public FlinkMonitoringConfigResponse getConfig() {
        requirePlugin();
        FlinkMonitoringConfig config = findCurrent();
        if (config == null) return FlinkMonitoringConfigResponse.builder().configured(false).authType("NONE").namespaces(List.of()).build();
        return response(config);
    }

    public FlinkMonitoringConfigResponse save(FlinkMonitoringConfigRequest request) {
        requirePlugin();
        String url = normalizeUrl(request.getPrometheusUrl());
        String authType = request.getAuthType();
        List<String> namespaces = normalizeNamespaces(request.getNamespaces());
        if (namespaces.isEmpty()) throw badRequest("请至少配置一个 Flink 命名空间");
        if ("BASIC".equals(authType) && !StringUtils.hasText(request.getUsername())) {
            throw badRequest("Basic Auth 需要填写用户名");
        }
        FlinkMonitoringConfig current = findCurrent();
        String secret = StringUtils.hasText(request.getSecret()) ? request.getSecret().trim() : null;
        if (!"NONE".equals(authType) && secret == null && (current == null || !authType.equals(current.getAuthType()))) {
            throw badRequest("请填写 Prometheus 访问密钥");
        }
        if (current == null) {
            current = new FlinkMonitoringConfig();
            current.setTenantId(tenantAccessService.requireCurrentTenantId());
            current.setCreatedBy(tenantAccessService.requireCurrentUser().getId());
        }
        current.setPrometheusUrl(url);
        current.setNamespaces(writeNamespaces(namespaces));
        current.setAuthType(authType);
        current.setUsername("BASIC".equals(authType) ? request.getUsername().trim() : null);
        current.setEncryptedSecret("NONE".equals(authType) ? null : secret != null ? secretCipher.encrypt(secret) : current.getEncryptedSecret());
        if (current.getId() == null) mapper.insert(current); else mapper.updateById(current);
        return response(current);
    }

    public boolean test(FlinkMonitoringConfigRequest request) {
        requirePlugin();
        ConfigData config = fromRequest(request);
        requestPrometheus(config, "/api/v1/query?query=up");
        return true;
    }

    public JsonNode query(String metric, String namespace, String app, String flinkJobId, int hours, Long requestedEnd) {
        requirePlugin();
        if (!StringUtils.hasText(namespace) || !StringUtils.hasText(app)) throw badRequest("请选择一个命名空间和 Flink 作业后再查询监控指标");
        if (hours < 1 || hours > 72) throw badRequest("时间范围必须在 1 到 72 小时之间");
        if (requestedEnd != null && requestedEnd <= 0) throw badRequest("结束时间必须是正数 Unix 秒");
        FlinkMonitoringConfig config = findCurrent();
        if (config == null) throw badRequest("请先配置 Prometheus 数据源和命名空间");
        List<String> allowedNamespaces = readNamespaces(config.getNamespaces());
        if (allowedNamespaces.isEmpty()) throw badRequest("请先配置 Flink 命名空间");
        if (!allowedNamespaces.contains(namespace)) throw badRequest("所选命名空间未在插件配置中启用");
        String appSelector = selector(namespace, app, allowedNamespaces);
        String jobSelector = withFlinkJobId(appSelector, flinkJobId);
        String expression = switch (metric) {
            case "tmProcessCpuLimitCores", "tmProcessCpuUsedCores", "tmProcessCpuQuotaUsagePercent" -> processResourceExpression(metric, processContainerSelector(namespace, app, "taskmanager"));
            case "jmProcessCpuLimitCores", "jmProcessCpuUsedCores", "jmProcessCpuQuotaUsagePercent" -> processResourceExpression(metric, processContainerSelector(namespace, app, "jobmanager"));
            case "tmProcessMemoryLimitGiB", "tmProcessMemoryUsedGiB" -> processResourceExpression(metric, processContainerSelector(namespace, app, "taskmanager"));
            case "jmProcessMemoryLimitGiB", "jmProcessMemoryUsedGiB" -> processResourceExpression(metric, processContainerSelector(namespace, app, "jobmanager"));
            default -> metricExpression(metric, appSelector, jobSelector);
        };
        int stepSeconds = hours > 24 ? 120 : 30;
        long end = alignedQueryEnd(System.currentTimeMillis() / 1000, requestedEnd, stepSeconds);
        long start = end - hours * 3600L;
        String query = encode(expression) + "&start=" + start + "&end=" + end + "&step=" + stepSeconds;
        return requestPrometheus(configData(config), "/api/v1/query_range?query=" + query).path("data").path("result");
    }

    static long alignedQueryEnd(long now, Long requestedEnd, int stepSeconds) {
        long end = requestedEnd == null ? now : Math.min(requestedEnd, now);
        return end - end % stepSeconds;
    }

    public List<String> labelValues(String label, String namespace, String flinkJobId) {
        requirePlugin();
        if (!"namespace".equals(label) && !"app".equals(label)) throw badRequest("不支持的标签");
        FlinkMonitoringConfig config = findCurrent();
        if (config == null) throw badRequest("请先配置 Prometheus 数据源");
        List<String> allowedNamespaces = readNamespaces(config.getNamespaces());
        boolean scopedJob = StringUtils.hasText(flinkJobId);
        if ("namespace".equals(label)) {
            if (!scopedJob || allowedNamespaces.isEmpty()) return allowedNamespaces;
            String jobSelector = withFlinkJobId(selector(null, null, allowedNamespaces), flinkJobId);
            return matchedLabelValues(config, label, jobLabelExpression(label, jobSelector));
        }
        if (!StringUtils.hasText(namespace)) throw badRequest("请选择命名空间后再查询 Flink 作业");
        if (!allowedNamespaces.contains(namespace)) throw badRequest("所选命名空间未在插件配置中启用");
        String namespaceSelector = selector(namespace, null, allowedNamespaces);
        String expression = scopedJob
                ? jobLabelExpression(label, withFlinkJobId(namespaceSelector, flinkJobId))
                : activeJobManagerAppExpression(namespaceSelector);
        return matchedLabelValues(config, label, expression);
    }

    private List<String> matchedLabelValues(FlinkMonitoringConfig config, String label, String expression) {
        JsonNode matches = requestPrometheus(configData(config), "/api/v1/query?query=" + encode(expression)).path("data").path("result");
        LinkedHashSet<String> values = new LinkedHashSet<>();
        matches.forEach(match -> {
            String value = match.path("metric").path(label).asText();
            if (StringUtils.hasText(value)) values.add(value);
        });
        return new ArrayList<>(values);
    }

    private JsonNode requestPrometheus(ConfigData config, String path) {
        try {
            HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(config.url() + path))
                    .timeout(Duration.ofSeconds(12)).header("Accept", "application/json").GET();
            if ("BASIC".equals(config.authType())) {
                String pair = config.username() + ":" + config.secret();
                builder.header("Authorization", "Basic " + Base64.getEncoder().encodeToString(pair.getBytes(StandardCharsets.UTF_8)));
            } else if ("BEARER".equals(config.authType())) {
                builder.header("Authorization", "Bearer " + config.secret());
            }
            HttpResponse<String> response = HTTP_CLIENT.send(builder.build(), HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                throw badRequest("Prometheus 返回 HTTP " + response.statusCode());
            }
            JsonNode body = objectMapper.readTree(response.body());
            if (!"success".equals(body.path("status").asText())) {
                throw badRequest("Prometheus 查询失败：" + body.path("error").asText("未知错误"));
            }
            return body;
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "连接 Prometheus 失败：" + e.getMessage(), e);
        }
    }

    private ConfigData configData(FlinkMonitoringConfig config) {
        return new ConfigData(config.getPrometheusUrl(), config.getAuthType(), config.getUsername(), secretCipher.decrypt(config.getEncryptedSecret()));
    }

    private ConfigData fromRequest(FlinkMonitoringConfigRequest request) {
        String url = normalizeUrl(request.getPrometheusUrl());
        String secret = request.getSecret();
        if (!"NONE".equals(request.getAuthType()) && !StringUtils.hasText(secret)) {
            FlinkMonitoringConfig old = findCurrent();
            if (old == null || !request.getAuthType().equals(old.getAuthType())) throw badRequest("请填写 Prometheus 访问密钥");
            secret = secretCipher.decrypt(old.getEncryptedSecret());
        }
        return new ConfigData(url, request.getAuthType(), request.getUsername(), secret);
    }

    private FlinkMonitoringConfig findCurrent() {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        return mapper.selectOne(new LambdaQueryWrapper<FlinkMonitoringConfig>().eq(FlinkMonitoringConfig::getTenantId, tenantId).last("LIMIT 1"));
    }

    private void requirePlugin() { builtinPluginService.requireInstalled(BuiltinPluginService.FLINK_MONITORING); }

    private FlinkMonitoringConfigResponse response(FlinkMonitoringConfig config) {
        return FlinkMonitoringConfigResponse.builder().configured(true).prometheusUrl(config.getPrometheusUrl())
                .namespaces(readNamespaces(config.getNamespaces())).authType(config.getAuthType()).username(config.getUsername())
                .secretConfigured(StringUtils.hasText(config.getEncryptedSecret())).build();
    }

    private static String normalizeUrl(String input) {
        try {
            URI uri = URI.create(input.trim());
            String scheme = uri.getScheme();
            if (!("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)) || !StringUtils.hasText(uri.getHost())
                    || uri.getUserInfo() != null || uri.getQuery() != null || uri.getFragment() != null
                    || (uri.getPath() != null && !uri.getPath().isEmpty() && !"/".equals(uri.getPath()))) {
                throw badRequest("Prometheus 地址请填写 http(s)://主机:端口，不要附带路径或凭据");
            }
            String host = uri.getHost().toLowerCase().replaceAll("\\.$", "");
            String addressLiteral = host.replace("[", "").replace("]", "");
            boolean localAddress = "localhost".equals(host) || host.endsWith(".localhost")
                    || "metadata.google.internal".equals(host) || "metadata.tencentyun.com".equals(host)
                    || addressLiteral.startsWith("127.") || "0.0.0.0".equals(addressLiteral)
                    || addressLiteral.startsWith("169.254.") || "100.100.100.200".equals(addressLiteral)
                    || "fd00:ec2::254".equalsIgnoreCase(addressLiteral) || "::1".equals(addressLiteral);
            if (!localAddress && (addressLiteral.matches("[0-9.]+") || addressLiteral.contains(":"))) {
                try {
                    java.net.InetAddress address = java.net.InetAddress.getByName(addressLiteral);
                    localAddress = address.isLoopbackAddress() || address.isLinkLocalAddress();
                } catch (Exception ignored) { }
            }
            if (localAddress) {
                throw badRequest("RayFlow 后端在容器中运行，localhost 指向后端容器。Docker 开发环境请使用 http://host.docker.internal:端口；Kubernetes 环境请使用 Prometheus Service 地址。");
            }
            return scheme.toLowerCase() + "://" + uri.getRawAuthority();
        } catch (IllegalArgumentException e) {
            if (e instanceof RuntimeException && e.getMessage() != null && e.getMessage().startsWith("Prometheus 地址")) throw e;
            throw badRequest("Prometheus 地址格式不正确");
        }
    }

    static String selector(String namespace, String app, List<String> allowedNamespaces) {
        StringBuilder result = new StringBuilder();
        if (StringUtils.hasText(namespace)) appendLabel(result, "namespace", namespace);
        else appendMatcher(result, "namespace", "=~", "^(" + String.join("|", allowedNamespaces.stream().map(FlinkMonitoringService::escapeRegex).toList()) + ")$");
        appendLabel(result, "app", app);
        return result.length() == 0 ? "" : "{" + result + "}";
    }

    private static void appendLabel(StringBuilder result, String label, String value) {
        if (!StringUtils.hasText(value)) return;
        if (result.length() > 0) result.append(',');
        result.append(label).append("=\"").append(value.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "\\n")).append('"');
    }

    private static void appendMatcher(StringBuilder result, String label, String operator, String value) {
        if (result.length() > 0) result.append(',');
        result.append(label).append(operator).append('"').append(value.replace("\\", "\\\\").replace("\"", "\\\"")).append('"');
    }

    private List<String> normalizeNamespaces(List<String> values) {
        if (values == null) return List.of();
        LinkedHashSet<String> normalized = new LinkedHashSet<>();
        for (String value : values) {
            if (value == null) continue;
            String namespace = value.trim();
            if (namespace.isEmpty()) continue;
            if (namespace.length() > 128 || !namespace.matches("[a-zA-Z0-9][a-zA-Z0-9._-]*")) {
                throw badRequest("命名空间名称格式不正确：" + namespace);
            }
            normalized.add(namespace);
        }
        if (normalized.size() > 100) throw badRequest("最多可配置 100 个命名空间");
        return new ArrayList<>(normalized);
    }

    private String writeNamespaces(List<String> namespaces) {
        try { return objectMapper.writeValueAsString(namespaces); }
        catch (Exception e) { throw new IllegalStateException("无法保存命名空间配置", e); }
    }

    private List<String> readNamespaces(String json) {
        if (!StringUtils.hasText(json)) return List.of();
        JsonNode node;
        try {
            node = objectMapper.readTree(json);
        } catch (Exception e) { throw new IllegalStateException("无法读取命名空间配置", e); }
        List<String> values = new ArrayList<>();
        node.forEach(value -> { if (value.isTextual()) values.add(value.asText()); });
        return normalizeNamespaces(values);
    }

    private static String escapeRegex(String value) {
        return value.replace("\\", "\\\\").replace(".", "\\.").replace("+", "\\+")
                .replace("*", "\\*").replace("?", "\\?").replace("^", "\\^")
                .replace("$", "\\$").replace("{", "\\{").replace("}", "\\}")
                .replace("(", "\\(").replace(")", "\\)").replace("|", "\\|");
    }

    static String metricExpression(String metric, String appSelector, String jobSelector) {
        return switch (metric) {
            case "tmCpu" -> "avg(flink_taskmanager_Status_JVM_CPU_Load" + appSelector + ") * 100";
            case "tmHeapUsedGiB" -> "sum(flink_taskmanager_Status_JVM_Memory_Heap_Used" + appSelector + ") / 1073741824";
            case "tmHeapMaxGiB" -> "sum(flink_taskmanager_Status_JVM_Memory_Heap_Max" + appSelector + ") / 1073741824";
            case "taskSlotsTotal" -> "sum(flink_jobmanager_taskSlotsTotal" + appSelector + ")";
            case "tmHeapUsagePercent" -> "100 * sum(flink_taskmanager_Status_JVM_Memory_Heap_Used" + appSelector + ") / clamp_min(sum(flink_taskmanager_Status_JVM_Memory_Heap_Max" + appSelector + "), 1)";
            case "tmGcTimeMsPerSecond" -> "avg(flink_taskmanager_Status_JVM_GarbageCollector_All_TimeMsPerSecond" + appSelector + ")";
            case "jmCpu" -> "avg(flink_jobmanager_Status_JVM_CPU_Load" + appSelector + ") * 100";
            case "jmHeapUsedGiB" -> "sum(flink_jobmanager_Status_JVM_Memory_Heap_Used" + appSelector + ") / 1073741824";
            case "jmHeapMaxGiB" -> "sum(flink_jobmanager_Status_JVM_Memory_Heap_Max" + appSelector + ") / 1073741824";
            case "jmHeapUsagePercent" -> "100 * sum(flink_jobmanager_Status_JVM_Memory_Heap_Used" + appSelector + ") / clamp_min(sum(flink_jobmanager_Status_JVM_Memory_Heap_Max" + appSelector + "), 1)";
            case "recordsIn" -> "sum(flink_taskmanager_job_task_numRecordsInPerSecond" + jobSelector + ")";
            case "recordsOut" -> "sum(flink_taskmanager_job_task_numRecordsOutPerSecond" + jobSelector + ")";
            case "taskBusyPercent" -> "100 * sum(flink_taskmanager_job_task_busyTimeMsPerSecond" + jobSelector + ") / clamp_min(sum(flink_taskmanager_job_task_busyTimeMsPerSecond" + jobSelector + ") + sum(flink_taskmanager_job_task_idleTimeMsPerSecond" + jobSelector + ") + sum(flink_taskmanager_job_task_backPressuredTimeMsPerSecond" + jobSelector + "), 1)";
            case "taskIdlePercent" -> "100 * sum(flink_taskmanager_job_task_idleTimeMsPerSecond" + jobSelector + ") / clamp_min(sum(flink_taskmanager_job_task_busyTimeMsPerSecond" + jobSelector + ") + sum(flink_taskmanager_job_task_idleTimeMsPerSecond" + jobSelector + ") + sum(flink_taskmanager_job_task_backPressuredTimeMsPerSecond" + jobSelector + "), 1)";
            case "backpressure" -> "100 * sum(flink_taskmanager_job_task_backPressuredTimeMsPerSecond" + jobSelector + ") / clamp_min(sum(flink_taskmanager_job_task_busyTimeMsPerSecond" + jobSelector + ") + sum(flink_taskmanager_job_task_idleTimeMsPerSecond" + jobSelector + ") + sum(flink_taskmanager_job_task_backPressuredTimeMsPerSecond" + jobSelector + "), 1)";
            case "checkpointDuration" -> "max(flink_jobmanager_job_lastCheckpointDuration" + jobSelector + ") / 1000";
            case "checkpointAge" -> "(time() - min(flink_jobmanager_job_lastCheckpointCompletedTimestamp" + jobSelector + ") / 1000) / 60";
            case "failedCheckpoints" -> "sum(flink_jobmanager_job_numberOfFailedCheckpoints" + jobSelector + ")";
            case "restarts" -> "sum(flink_jobmanager_job_numRestarts" + jobSelector + ")";
            default -> throw badRequest("不支持的监控指标");
        };
    }

    private static String processResourceExpression(String metric, String containerSelector) {
        return switch (metric) {
            case "tmProcessCpuLimitCores", "jmProcessCpuLimitCores" -> "sum(kube_pod_container_resource_limits" + addMatchers(containerSelector, ",resource=\"cpu\",unit=\"core\"") + ")";
            case "tmProcessCpuUsedCores", "jmProcessCpuUsedCores" -> "sum(rate(container_cpu_usage_seconds_total" + containerSelector + "[5m]))";
            case "tmProcessCpuQuotaUsagePercent", "jmProcessCpuQuotaUsagePercent" -> "100 * sum(rate(container_cpu_usage_seconds_total" + containerSelector + "[5m])) / clamp_min(sum(kube_pod_container_resource_limits" + addMatchers(containerSelector, ",resource=\"cpu\",unit=\"core\"") + "), 0.001)";
            case "tmProcessMemoryLimitGiB", "jmProcessMemoryLimitGiB" -> "sum(kube_pod_container_resource_limits" + addMatchers(containerSelector, ",resource=\"memory\",unit=\"byte\"") + ") / 1073741824";
            case "tmProcessMemoryUsedGiB", "jmProcessMemoryUsedGiB" -> "sum(container_memory_working_set_bytes" + containerSelector + ") / 1073741824";
            default -> throw badRequest("不支持的监控指标");
        };
    }

    private static String processContainerSelector(String namespace, String app, String role) {
        StringBuilder selector = new StringBuilder();
        appendLabel(selector, "namespace", namespace);
        String podPattern = switch (role) {
            case "taskmanager" -> "^" + escapeRegex(app) + "-taskmanager-.*$";
            case "jobmanager" -> "^" + escapeRegex(app) + "-[^-]+-[^-]+$";
            default -> "^" + escapeRegex(app) + "-.*$";
        };
        appendMatcher(selector, "pod", "=~", podPattern);
        appendLabel(selector, "container", "flink-main-container");
        return "{" + selector + "}";
    }

    private static String addMatchers(String selector, String matchers) {
        return selector.substring(0, selector.length() - 1) + matchers + "}";
    }

    static String activeJobManagerAppExpression(String namespaceSelector) {
        return "up{job=\"monitoring/flink-metrics\",component=\"jobmanager\"" + selectorContents(namespaceSelector) + "} == 1";
    }

    static String withFlinkJobId(String selector, String flinkJobId) {
        if (!StringUtils.hasText(flinkJobId)) return selector;
        if (!flinkJobId.matches("[0-9a-fA-F]{32}")) throw badRequest("Flink Job ID 格式不正确");
        return addMatchers(selector, ",job_id=\"" + flinkJobId.toLowerCase(Locale.ROOT) + "\"");
    }

    static String jobLabelExpression(String label, String jobSelector) {
        return "max by (" + label + ") (flink_jobmanager_job_uptime" + jobSelector
                + " or flink_taskmanager_job_task_numRecordsOut" + jobSelector + ")";
    }

    private static String selectorContents(String selector) { return selector.isEmpty() ? "" : "," + selector.substring(1, selector.length() - 1); }

    private static String encode(String value) { return URLEncoder.encode(value, StandardCharsets.UTF_8); }
    private static BusinessException badRequest(String message) { return new BusinessException(ResultCode.BAD_REQUEST.getCode(), message); }
    private record ConfigData(String url, String authType, String username, String secret) { }
}
