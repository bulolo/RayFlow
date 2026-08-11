package com.rayflow.flink.client;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.web.client.HttpStatusCodeException;

@Slf4j
public class FlinkErrorParser {

    private static final ObjectMapper objectMapper = new ObjectMapper();

    public static String parse(Throwable e) {
        if (e == null) {
            return "未知错误";
        }

        String body = findFlinkErrorBody(e);
        if (body != null && !body.isBlank()) {
            String parsed = parseFlinkErrorBody(body);
            if (parsed != null && !parsed.isBlank()) {
                return parsed;
            }
        }

        String rawMessage = e.getMessage();
        if (rawMessage != null) {
            // Check if there is JSON nested in the exception message
            int jsonStart = rawMessage.indexOf('{');
            if (jsonStart >= 0) {
                int jsonEnd = rawMessage.lastIndexOf('}');
                if (jsonEnd > jsonStart) {
                    try {
                        String potentialJson = rawMessage.substring(jsonStart, jsonEnd + 1);
                        String parsed = parseFlinkErrorBody(potentialJson);
                        if (parsed != null && !parsed.isBlank()) {
                            return parsed;
                        }
                    } catch (Exception ignored) {
                    }
                }
            }
            return extractRootCause(rawMessage);
        }

        return e.toString();
    }

    public static String formatFull(Throwable e) {
        if (e == null) {
            return "未知错误";
        }
        String body = findFlinkErrorBody(e);
        if (body != null && !body.isBlank()) {
            String parsed = formatFlinkErrorBody(body);
            if (parsed != null && !parsed.isBlank()) {
                return parsed;
            }
        }

        return formatStackTrace(e);
    }

    private static String formatStackTrace(Throwable error) {
        StringBuilder builder = new StringBuilder();
        Throwable current = error;
        while (current != null) {
            if (!builder.isEmpty()) {
                builder.append(System.lineSeparator()).append("Caused by: ");
            }
            builder.append(current);
            for (StackTraceElement element : current.getStackTrace()) {
                builder.append(System.lineSeparator()).append("\tat ").append(element);
            }
            current = current.getCause();
        }
        return builder.toString().trim();
    }

    private static String findFlinkErrorBody(Throwable e) {
        Throwable current = e;
        while (current != null) {
            if (current instanceof HttpStatusCodeException httpError) {
                String body = httpError.getResponseBodyAsString();
                if (body != null && !body.isBlank()) {
                    return body;
                }
            }
            String body = extractJsonBody(current.getMessage());
            if (body != null && !body.isBlank()) {
                return body;
            }
            current = current.getCause();
        }
        return null;
    }

    private static String extractJsonBody(String message) {
        if (message == null || message.isBlank()) {
            return null;
        }
        int start = message.indexOf('{');
        int end = message.lastIndexOf('}');
        if (start < 0 || end <= start) {
            return null;
        }
        String body = message.substring(start, end + 1);
        try {
            JsonNode node = objectMapper.readTree(body);
            return node.has("errors") ? body : null;
        } catch (Exception ignored) {
            return null;
        }
    }

    private static String formatFlinkErrorBody(String body) {
        try {
            JsonNode node = objectMapper.readTree(body);
            if (!node.has("errors")) {
                return null;
            }
            JsonNode errorsNode = node.get("errors");
            if (!errorsNode.isArray() || errorsNode.isEmpty()) {
                return null;
            }
            StringBuilder result = new StringBuilder();
            for (JsonNode error : errorsNode) {
                if (!result.isEmpty()) {
                    result.append("\n\n---\n\n");
                }
                result.append(error.asText());
            }
            return result.toString();
        } catch (Exception ignored) {
            return null;
        }
    }

    private static String parseFlinkErrorBody(String body) {
        try {
            JsonNode node = objectMapper.readTree(body);
            if (!node.has("errors")) {
                return null;
            }
            JsonNode errorsNode = node.get("errors");
            if (!errorsNode.isArray() || errorsNode.isEmpty()) {
                return null;
            }
            String fallback = null;
            for (int i = errorsNode.size() - 1; i >= 0; i--) {
                String rootCause = extractRootCause(errorsNode.get(i).asText());
                if (rootCause == null || rootCause.isBlank()) {
                    continue;
                }
                if (fallback == null) {
                    fallback = rootCause;
                }
                if (!isGenericGatewayError(rootCause)) {
                    return rootCause;
                }
            }
            return fallback;
        } catch (Exception ignored) {
            return null;
        }
    }

    private static boolean isGenericGatewayError(String message) {
        String normalized = message == null ? "" : message.trim().toLowerCase();
        return normalized.equals("internal server error.")
                || normalized.equals("internal server error")
                || normalized.equals("failed to fetchresults.")
                || normalized.equals("failed to fetchresults")
                || normalized.startsWith("failed to execute the operation");
    }

    private static String extractRootCause(String stackTrace) {
        if (stackTrace == null || stackTrace.isBlank()) {
            return "未知错误";
        }

        String[] lines = stackTrace.split("\n");
        String lastCausedBy = null;
        for (String line : lines) {
            String trimmed = line.trim();
            if (trimmed.startsWith("Caused by:")) {
                lastCausedBy = trimmed;
            }
        }

        if (lastCausedBy != null) {
            String cause = lastCausedBy.substring(10).trim(); // remove "Caused by:"
            int colonIndex = cause.indexOf(':');
            if (colonIndex > 0) {
                String className = cause.substring(0, colonIndex).trim();
                if (className.contains(".")) {
                    return cause.substring(colonIndex + 1).trim();
                }
            }
            return cause;
        }

        if (lines.length > 0) {
            String firstLine = lines[0].trim();
            int colonIndex = firstLine.indexOf(':');
            if (colonIndex > 0) {
                String className = firstLine.substring(0, colonIndex).trim();
                if (className.contains(".")) {
                    return firstLine.substring(colonIndex + 1).trim();
                }
            }
            return firstLine;
        }

        return stackTrace;
    }
}
