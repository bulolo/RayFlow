package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import org.springframework.util.StringUtils;

import java.util.regex.Pattern;

public final class KubernetesResourceSpecPolicy {

    private static final Pattern MEMORY_QUANTITY_PATTERN = Pattern.compile("^\\d+(Ki|Mi|Gi|Ti|Pi|Ei)$");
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

}
