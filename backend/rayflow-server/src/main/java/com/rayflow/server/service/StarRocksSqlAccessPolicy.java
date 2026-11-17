package com.rayflow.server.service;

import java.util.Locale;
import java.util.regex.Pattern;

/** Keeps read-only StarRocks query permission from executing SQL mutations. */
public final class StarRocksSqlAccessPolicy {

    private static final Pattern MUTATING_PERMISSION_REQUIRED = Pattern.compile(
            "(?is)^(SELECT|WITH|SHOW|DESC|DESCRIBE|EXPLAIN)\\b.*"
    );

    private StarRocksSqlAccessPolicy() {
    }

    public static String requiredPermission(String sql) {
        String normalized = stripLeadingComments(sql).trim();
        if (!MUTATING_PERMISSION_REQUIRED.matcher(normalized).matches()) {
            return "starrocks:execute";
        }
        if (normalized.regionMatches(true, 0, "SELECT", 0, 6)
                || normalized.regionMatches(true, 0, "WITH", 0, 4)) {
            try {
                StarRocksReadOnlySql.validate(sql);
            } catch (RuntimeException ignored) {
                return "starrocks:execute";
            }
        }
        String withoutTrailingTerminator = normalized.endsWith(";")
                ? normalized.substring(0, normalized.length() - 1).trim() : normalized;
        return withoutTrailingTerminator.contains(";")
                ? "starrocks:execute" : "starrocks:query";
    }

    private static String stripLeadingComments(String sql) {
        String normalized = sql == null ? "" : sql.trim();
        while (true) {
            if (normalized.startsWith("/*")) {
                int end = normalized.indexOf("*/", 2);
                if (end < 0) return normalized;
                normalized = normalized.substring(end + 2).trim();
                continue;
            }
            if (normalized.startsWith("--") || normalized.startsWith("#")) {
                int end = normalized.indexOf('\n');
                if (end < 0) return "";
                normalized = normalized.substring(end + 1).trim();
                continue;
            }
            return normalized.toUpperCase(Locale.ROOT);
        }
    }
}
