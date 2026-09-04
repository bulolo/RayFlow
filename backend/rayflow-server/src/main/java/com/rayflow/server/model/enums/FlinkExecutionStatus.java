package com.rayflow.server.model.enums;

import java.util.Locale;
import java.util.Set;

public enum FlinkExecutionStatus {
    SUBMITTING,
    RUNNING,
    RESTARTING,
    FINISHED,
    FAILED,
    CANCELED;

    private static final Set<String> TERMINAL_ALIASES = Set.of("FINISHED", "FAILED", "ERROR", "CANCELED", "CANCELLED", "STOPPED");

    public String value() {
        return name();
    }

    public static boolean isTerminal(String status) {
        return status != null && TERMINAL_ALIASES.contains(status.trim().toUpperCase(Locale.ROOT));
    }

    public static boolean isActive(String status) {
        if (status == null) {
            return false;
        }
        String normalized = status.trim().toUpperCase(Locale.ROOT);
        return SUBMITTING.value().equals(normalized)
                || RUNNING.value().equals(normalized)
                || RESTARTING.value().equals(normalized);
    }

    public static long retentionSeconds(String status, long finishedSeconds, long failedSeconds, long canceledSeconds) {
        String normalized = status == null ? "" : status.trim().toUpperCase(Locale.ROOT);
        if ("FAILED".equals(normalized) || "ERROR".equals(normalized)) {
            return Math.max(0, failedSeconds);
        }
        if ("CANCELED".equals(normalized) || "CANCELLED".equals(normalized) || "STOPPED".equals(normalized)) {
            return Math.max(0, canceledSeconds);
        }
        return Math.max(0, finishedSeconds);
    }
}
