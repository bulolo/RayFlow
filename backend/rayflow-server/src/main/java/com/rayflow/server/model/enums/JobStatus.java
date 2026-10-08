package com.rayflow.server.model.enums;

import java.util.Locale;

public enum JobStatus {
    CREATED,
    SUBMITTING,
    RUNNING,
    FINISHED,
    FAILED,
    CANCELED,
    SUSPENDED;

    public String value() {
        return name();
    }

    public boolean is(String status) {
        return status != null && value().equalsIgnoreCase(status);
    }

    public static String normalizeRuntimeState(String status) {
        if (status == null || status.isBlank()) {
            return CREATED.value();
        }
        return switch (status.trim().toUpperCase(Locale.ROOT)) {
            case "RUNNING", "RESTARTING", "RECONCILING", "INITIALIZING" -> RUNNING.value();
            case "FINISHED" -> FINISHED.value();
            case "FAILED", "FAILING", "ERROR" -> FAILED.value();
            case "CANCELED", "CANCELLED", "CANCELLING", "STOPPED" -> CANCELED.value();
            case "SUSPENDED" -> SUSPENDED.value();
            case "SUBMITTING" -> SUBMITTING.value();
            default -> CREATED.value();
        };
    }

    public static boolean isRestartingRuntimeState(String status) {
        return status != null && "RESTARTING".equalsIgnoreCase(status.trim());
    }

    public static boolean isStartBlocked(String status) {
        return RUNNING.value().equalsIgnoreCase(status)
                || SUBMITTING.value().equalsIgnoreCase(status);
    }

    public static boolean isTerminal(String status) {
        return FlinkExecutionStatus.isTerminal(status);
    }

    public static boolean isActive(String status) {
        return CREATED.value().equalsIgnoreCase(status)
                || SUBMITTING.value().equalsIgnoreCase(status)
                || RUNNING.value().equalsIgnoreCase(status);
    }
}
