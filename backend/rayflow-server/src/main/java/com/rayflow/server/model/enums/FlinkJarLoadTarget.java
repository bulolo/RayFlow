package com.rayflow.server.model.enums;

import java.util.Locale;

public enum FlinkJarLoadTarget {
    USER_LIB,
    FLINK_LIB,
    PLUGIN;

    public static FlinkJarLoadTarget from(String value) {
        if (value == null || value.isBlank()) {
            return USER_LIB;
        }
        return valueOf(value.trim().toUpperCase(Locale.ROOT));
    }
}
