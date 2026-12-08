package com.rayflow.server.model.enums;

public final class JobTypeCompatibility {

    public static final String DB_SQL = "DB_SQL";
    public static final String LEGACY_DB_SQL = "STARROCKS_SQL";

    private JobTypeCompatibility() {
    }

    public static String normalizeType(String type) {
        return LEGACY_DB_SQL.equalsIgnoreCase(type) ? DB_SQL : type;
    }

    public static String normalizeExecutionMode(String mode) {
        return "starrocks-sql".equalsIgnoreCase(mode) ? "db-sql" : mode;
    }
}
