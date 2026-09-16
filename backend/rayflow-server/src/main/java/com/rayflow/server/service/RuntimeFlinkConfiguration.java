package com.rayflow.server.service;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;

import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/** Shared validation for runtime defaults and the final Application configuration. */
public final class RuntimeFlinkConfiguration {
    private static final ObjectMapper JSON = new ObjectMapper().enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
            .enable(com.fasterxml.jackson.databind.DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
    private static final Set<String> MANAGED = Set.of(
            "kubernetes.cluster-id", "kubernetes.namespace", "kubernetes.service-account",
            "kubernetes.container.image", "kubernetes.container.image.pull-policy",
            "kubernetes.rest-service.exposed.type", "slotmanager.number-of-slots.max",
            "kubernetes.jobmanager.memory.limit-factor", "kubernetes.taskmanager.memory.limit-factor");
    private static final Set<String> RESOURCE_KEYS = JobDefinitionPolicy.controlledFlinkConfigKeys("k8s-application");
    private static final Pattern MEMORY = Pattern.compile("^(\\d+)\\s*([a-z]*)$");

    private RuntimeFlinkConfiguration() { }

    public static Map<String, Object> parseRuntime(String value) {
        Map<String, Object> result = new LinkedHashMap<>();
        if (value == null || value.isBlank()) return result;
        if (value.length() > 65536) throw invalid("高级 Flink 配置不能超过 65536 字符");
        try {
            var root = JSON.readTree(value);
            if (root == null || !root.isObject()) throw invalid("高级 Flink 配置必须是 JSON 对象");
            var fields = root.fields();
            while (fields.hasNext()) {
                var field = fields.next();
                String key = field.getKey();
                if (key.isBlank() || !key.equals(key.trim())) throw invalid("Flink 配置名称不能为空或包含首尾空格");
                if (MANAGED.contains(key) || RESOURCE_KEYS.contains(key)) {
                    throw invalid(key + " 由运行资源或专用字段管理，请在对应字段设置");
                }
                var item = field.getValue();
                if (!item.isTextual() && !item.isNumber() && !item.isBoolean()) {
                    throw invalid(key + " 必须为字符串、数字或布尔值，不能为 null、数组或对象");
                }
                result.put(key, item.asText());
            }
            return result;
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw invalid("高级 Flink 配置不是有效 JSON，且不能包含重复配置项");
        }
    }

    public static String normalize(String value) {
        try {
            return JSON.writeValueAsString(parseRuntime(value));
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw invalid("高级 Flink 配置序列化失败");
        }
    }

    public static void validateJobManagerMemory(Map<String, Object> config, String containerMemory) {
        if (config.keySet().stream().noneMatch(k -> k.startsWith("jobmanager.memory."))) return;
        String quantity = KubernetesResourceSpecPolicy.memoryQuantityOrDefault(containerMemory, "1024Mi", "JM 内存");
        long total = kubernetesBytes(quantity);
        long offHeap = bytes(config, "off-heap.size", "128m");
        long metaspace = bytes(config, "jvm-metaspace.size", "256m");
        long min = bytes(config, "jvm-overhead.min", "192m");
        long max = bytes(config, "jvm-overhead.max", "1g");
        if (min > max) throw invalid("JM JVM Overhead 最小值不能大于最大值");
        double fraction;
        try {
            fraction = Double.parseDouble(String.valueOf(config.getOrDefault("jobmanager.memory.jvm-overhead.fraction", "0.1")));
        } catch (NumberFormatException e) { throw invalid("JM JVM Overhead fraction 必须为 0～1 之间的数字"); }
        if (!Double.isFinite(fraction) || fraction < 0 || fraction >= 1) throw invalid("JM JVM Overhead fraction 必须满足 0 ≤ fraction < 1");
        long overhead = Math.max(min, Math.min(max, (long) (total * fraction)));
        long heap = bytes(config, "heap.size", "0b");
        var required = BigDecimal.valueOf(heap).add(BigDecimal.valueOf(offHeap)).add(BigDecimal.valueOf(metaspace));
        boolean explicitHeap = config.containsKey("jobmanager.memory.heap.size");
        if (config.containsKey("jobmanager.memory.flink.size")) {
            long flink = bytes(config, "flink.size", "0b");
            // Flink derives Off-heap from Total Flink Memory minus Heap when it is omitted.
            if (explicitHeap && !config.containsKey("jobmanager.memory.off-heap.size")) {
                if (flink < heap) throw invalid("JM Heap 不能超过 Flink 总内存");
                offHeap = flink - heap;
            }
            if (flink <= offHeap || (explicitHeap && BigDecimal.valueOf(flink).compareTo(BigDecimal.valueOf(heap).add(BigDecimal.valueOf(offHeap))) != 0)) {
                throw invalid("JM Flink 总内存必须等于 Heap + Off-heap，且 Heap 必须大于 0");
            }
            required = BigDecimal.valueOf(flink).add(BigDecimal.valueOf(metaspace));
            explicitHeap = true;
        }
        if (explicitHeap) {
            var remaining = BigDecimal.valueOf(total).subtract(required);
            if ((config.containsKey("jobmanager.memory.heap.size") && heap == 0)
                    || remaining.compareTo(BigDecimal.valueOf(min)) < 0 || remaining.compareTo(BigDecimal.valueOf(max)) > 0) {
                throw invalid("JM 内存预算不匹配：Heap + Off-heap + Metaspace 与容器 " + quantity
                        + " 的差额必须落在 JVM Overhead min/max 范围内，请调整 JM 内存或高级配置");
            }
        } else if (required.add(BigDecimal.valueOf(overhead)).compareTo(BigDecimal.valueOf(total)) >= 0) {
            throw invalid("JM 内存预算不足：堆外、Metaspace 和 JVM Overhead 已占满容器 " + quantity);
        }
    }

    private static long bytes(Map<String, Object> config, String suffix, String fallback) {
        String key = "jobmanager.memory." + suffix;
        String raw = String.valueOf(config.getOrDefault(key, fallback)).trim().toLowerCase(Locale.ROOT);
        var match = MEMORY.matcher(raw);
        if (!match.matches()) throw invalid(key + " 内存格式无效，例如 4096m 或 1g");
        int power = switch (match.group(2)) {
            case "", "b", "bytes" -> 0;
            case "k", "kb", "kib" -> 1;
            case "m", "mb", "mib" -> 2;
            case "g", "gb", "gib" -> 3;
            case "t", "tb", "tib" -> 4;
            default -> -1;
        };
        if (power < 0) throw invalid(key + " 内存单位无效，例如 m 或 g");
        try {
            return new BigDecimal(match.group(1)).multiply(BigDecimal.valueOf(1024).pow(power)).longValueExact();
        } catch (ArithmeticException e) { throw invalid(key + " 内存值过大"); }
    }

    private static long kubernetesBytes(String quantity) {
        int power = java.util.List.of("Ki", "Mi", "Gi", "Ti", "Pi", "Ei").indexOf(quantity.substring(quantity.length() - 2)) + 1;
        try {
            return new BigDecimal(quantity.substring(0, quantity.length() - 2)).multiply(BigDecimal.valueOf(1024).pow(power)).longValueExact();
        } catch (ArithmeticException e) { throw invalid("JM 内存值过大"); }
    }

    private static BusinessException invalid(String message) {
        return new BusinessException(ResultCode.BAD_REQUEST.getCode(), message);
    }
}
