package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import org.springframework.util.StringUtils;

import java.util.regex.Pattern;

public final class KubernetesResourceSpecPolicy {

    private static final Pattern MEMORY_QUANTITY_PATTERN = Pattern.compile("^\\d+(Ki|Mi|Gi|Ti|Pi|Ei)$");
    private static final Pattern NORMALIZABLE_MEMORY_QUANTITY_PATTERN = Pattern.compile("^(\\d+(?:\\.\\d+)?)\\s*([a-zA-Z]*)$");
    private static final String MEMORY_UNIT_HINT = "必须使用 Kubernetes 二进制单位，例如 1024Mi 或 2Gi";

    private KubernetesResourceSpecPolicy() {
    }

    public static void validateMemoryQuantity(String value, String label) {
        if (!StringUtils.hasText(value)) {
            return;
        }
        String trimmed = value.trim();
        if (!MEMORY_QUANTITY_PATTERN.matcher(trimmed).matches()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), label + MEMORY_UNIT_HINT);
        }
    }

    public static String memoryQuantityOrDefault(String value, String defaultValue, String label) {
        String resolved = StringUtils.hasText(value) ? value.trim() : defaultValue;
        validateMemoryQuantity(resolved, label);
        return resolved;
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
