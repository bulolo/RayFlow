package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;

import java.time.DateTimeException;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class RuntimeVariableRenderer {

    private static final Pattern PLACEHOLDER_PATTERN = Pattern.compile("\\$\\{([A-Za-z_][A-Za-z0-9_-]*)}");
    private static final Pattern DATE_FORMAT_PATTERN = Pattern.compile("[yYuUMdHhmsS:/_ .-]+");

    private RuntimeVariableRenderer() {
    }

    static Map<String, String> resolveVariableValues(Map<String, String> variables) {
        Map<String, String> resolved = new LinkedHashMap<>();
        variables.forEach((key, value) -> resolved.put(key, renderDatePlaceholders(value == null ? "" : value)));
        return resolved;
    }

    static String render(String value, Map<String, String> variables, boolean failOnMissing) {
        if (value == null || value.isBlank()) {
            return value;
        }
        Map<String, String> resolvedVariables = resolveVariableValues(variables);
        Matcher matcher = PLACEHOLDER_PATTERN.matcher(renderDatePlaceholders(value));
        StringBuilder rendered = new StringBuilder();
        String missingName = null;
        while (matcher.find()) {
            String variableName = matcher.group(1);
            if (!resolvedVariables.containsKey(variableName)) {
                if (failOnMissing) {
                    missingName = variableName;
                    break;
                }
                continue;
            }
            matcher.appendReplacement(rendered, Matcher.quoteReplacement(resolvedVariables.get(variableName)));
        }
        if (missingName != null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "未定义的变量: ${" + missingName + "}");
        }
        matcher.appendTail(rendered);
        return rendered.toString();
    }

    private static String renderDatePlaceholders(String value) {
        Matcher matcher = PLACEHOLDER_PATTERN.matcher(value);
        StringBuilder rendered = new StringBuilder();
        while (matcher.find()) {
            String expression = matcher.group(1);
            String dateValue = tryFormatDate(expression);
            if (dateValue == null) {
                continue;
            }
            matcher.appendReplacement(rendered, Matcher.quoteReplacement(dateValue));
        }
        matcher.appendTail(rendered);
        return rendered.toString();
    }

    private static String tryFormatDate(String expression) {
        if (!DATE_FORMAT_PATTERN.matcher(expression).matches()
                || (!expression.contains("y") && !expression.contains("Y")
                && !expression.contains("M") && !expression.contains("d"))) {
            return null;
        }
        try {
            return LocalDateTime.now().format(DateTimeFormatter.ofPattern(expression));
        } catch (IllegalArgumentException | DateTimeException e) {
            return null;
        }
    }
}
