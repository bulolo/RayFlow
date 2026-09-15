package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import org.springframework.util.StringUtils;

import java.util.regex.Pattern;

public final class KubernetesResourceSpecPolicy {

    private static final Pattern MEMORY_QUANTITY_PATTERN = Pattern.compile("^(\\d+(?:\\.\\d+)?)\\s*(Ki|Mi|Gi|Ti|Pi|Ei)$");
    private static final Pattern NORMALIZABLE_MEMORY_QUANTITY_PATTERN = Pattern.compile("^(\\d+(?:\\.\\d+)?)\\s*([a-zA-Z]*)$");
    private static final String MEMORY_UNIT_HINT = "必须使用 Kubernetes 二进制单位，例如 1024Mi 或 2Gi";

    private KubernetesResourceSpecPolicy() {
    }

    public static void validateMemoryQuantity(String value, String label) {
        if (!StringUtils.hasText(value)) {
            return;
        }
        canonicalMemoryQuantity(value, label);
    }

    public static String memoryQuantityOrDefault(String value, String defaultValue, String label) {
        String resolved = StringUtils.hasText(value) ? value.trim() : defaultValue;
        return canonicalMemoryQuantity(resolved, label);
    }

    public static String canonicalMemoryQuantity(String value, String label) {
        var match = MEMORY_QUANTITY_PATTERN.matcher(value.trim());
        if (match.matches()) {
            var amount = new java.math.BigDecimal(match.group(1));
            var units = java.util.List.of("Ki", "Mi", "Gi", "Ti", "Pi", "Ei");
            for (int index = units.indexOf(match.group(2)); index >= 0; index--, amount = amount.multiply(java.math.BigDecimal.valueOf(1024))) {
                var exact = amount.stripTrailingZeros();
                if (exact.signum() > 0 && exact.scale() <= 0 && exact.compareTo(java.math.BigDecimal.valueOf(Long.MAX_VALUE)) <= 0) {
                    return exact.toPlainString() + units.get(index);
                }
            }
        }
        throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), label + MEMORY_UNIT_HINT + "，且必须大于 0、可精确表示为整数 KiB");
    }

    public static void validateCpu(Double value, String label) {
        if (value == null) return;
        if (!Double.isFinite(value) || value < 0.001 || value > 1024
                || java.math.BigDecimal.valueOf(value).stripTrailingZeros().scale() > 3) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), label + "必须在 0.001～1024 核之间，最多 3 位小数");
        }
    }

    public static String normalizeMemoryQuantity(Object value, String label) {
        String raw = value == null ? "" : String.valueOf(value).trim();
        if (!StringUtils.hasText(raw)) {
            return null;
        }
        java.util.regex.Matcher matcher = NORMALIZABLE_MEMORY_QUANTITY_PATTERN.matcher(raw);
        if (!matcher.matches()) {
            return null;
        }
        double amount;
        try {
            amount = Double.parseDouble(matcher.group(1));
        } catch (NumberFormatException exception) {
            return null;
        }
        if (!Double.isFinite(amount) || amount <= 0) {
            return null;
        }
        String unit = matcher.group(2).toLowerCase(java.util.Locale.ROOT);
        String normalized = switch (unit) {
            case "", "m", "mb", "mi", "mib" -> integerQuantity(amount, "Mi");
            case "g", "gb", "gi", "gib" -> {
                if (amount == Math.rint(amount)) {
                    yield integerQuantity(amount, "Gi");
                }
                yield integerQuantity(amount * 1024, "Mi");
            }
            case "k", "kb", "ki", "kib" -> integerQuantity(amount, "Ki");
            case "t", "tb", "ti", "tib" -> integerQuantity(amount, "Ti");
            default -> null;
        };
        if (normalized != null) {
            validateMemoryQuantity(normalized, label);
        }
        return normalized;
    }

    private static String integerQuantity(double amount, String unit) {
        if (amount != Math.rint(amount) || amount > Long.MAX_VALUE) {
            return null;
        }
        return ((long) amount) + unit;
    }

}
