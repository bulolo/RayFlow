package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;

import java.time.DateTimeException;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class RuntimeVariableRenderer {

    private static final Pattern PLACEHOLDER_PATTERN = Pattern.compile("\\$\\{([^}]+)}");
    private static final Pattern VARIABLE_NAME_PATTERN = Pattern.compile("[A-Za-z_][A-Za-z0-9_-]*");
    private static final Pattern DATE_FORMAT_PATTERN = Pattern.compile("[yYuUMdHhmsS:/_ .-]+");
    private static final Pattern RELATIVE_DATE_PATTERN = Pattern.compile("now([+-]\\d+[dhms])?:(.+)");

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
            String variableName = matcher.group(1).trim();
            if (!VARIABLE_NAME_PATTERN.matcher(variableName).matches()) {
                continue;
            }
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

    static Set<String> referencedVariables(String... values) {
        Set<String> names = new LinkedHashSet<>();
        for (String value : values) {
            if (value == null || !value.contains("${")) continue;
            Matcher matcher = PLACEHOLDER_PATTERN.matcher(value);
            while (matcher.find()) {
                String expression = matcher.group(1);
                String name = expression.trim();
                if (VARIABLE_NAME_PATTERN.matcher(name).matches() && tryFormatDate(expression) == null) {
                    names.add(name);
                }
            }
        }
        return names;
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
        String relativeDateValue = tryFormatRelativeDate(expression);
        if (relativeDateValue != null) {
            return relativeDateValue;
        }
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

    private static String tryFormatRelativeDate(String expression) {
        Matcher matcher = RELATIVE_DATE_PATTERN.matcher(expression.trim());
        if (!matcher.matches()) {
            return null;
        }
        String offset = matcher.group(1);
        String pattern = matcher.group(2).trim();
        if (!DATE_FORMAT_PATTERN.matcher(pattern).matches()) {
            return null;
        }
        try {
            LocalDateTime dateTime = applyOffset(LocalDateTime.now(), offset);
            return dateTime.format(DateTimeFormatter.ofPattern(pattern));
        } catch (IllegalArgumentException | DateTimeException e) {
            return null;
        }
    }

    private static LocalDateTime applyOffset(LocalDateTime dateTime, String offset) {
        if (offset == null || offset.isBlank()) {
            return dateTime;
        }
        int amount = Integer.parseInt(offset.substring(0, offset.length() - 1));
        String unit = offset.substring(offset.length() - 1).toLowerCase(Locale.ROOT);
        return switch (unit) {
            case "d" -> dateTime.plusDays(amount);
            case "h" -> dateTime.plusHours(amount);
            case "m" -> dateTime.plusMinutes(amount);
            case "s" -> dateTime.plusSeconds(amount);
            default -> dateTime;
        };
    }
}
