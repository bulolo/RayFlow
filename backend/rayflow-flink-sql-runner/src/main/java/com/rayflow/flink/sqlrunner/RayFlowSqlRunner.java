package com.rayflow.flink.sqlrunner;

import org.apache.flink.streaming.api.environment.StreamExecutionEnvironment;
import org.apache.flink.table.api.EnvironmentSettings;
import org.apache.flink.table.api.StatementSet;
import org.apache.flink.table.api.bridge.java.StreamTableEnvironment;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

public class RayFlowSqlRunner {

    public static void main(String[] args) {
        Map<String, String> parameters = parseArgs(args);
        String encodedSql = parameters.get("sql-base64");
        if (encodedSql == null || encodedSql.isBlank()) {
            throw new IllegalArgumentException("--sql-base64 is required");
        }

        String sql = new String(Base64.getUrlDecoder().decode(encodedSql), StandardCharsets.UTF_8);
        String encodedJobName = parameters.get("job-name-base64");
        String jobName = encodedJobName == null || encodedJobName.isBlank()
                ? null
                : new String(Base64.getUrlDecoder().decode(encodedJobName), StandardCharsets.UTF_8);
        StreamExecutionEnvironment env = StreamExecutionEnvironment.getExecutionEnvironment();
        int parallelism = parseInt(parameters.get("parallelism"), 1);
        if (parallelism > 0) {
            env.setParallelism(parallelism);
        }

        String upperSql = sql.toUpperCase(Locale.ROOT);
        boolean isBatch = upperSql.contains("EXECUTION.RUNTIME-MODE") && upperSql.contains("BATCH");
        EnvironmentSettings settings = isBatch
                ? EnvironmentSettings.newInstance().inBatchMode().build()
                : EnvironmentSettings.newInstance().inStreamingMode().build();
        StreamTableEnvironment tableEnv = StreamTableEnvironment.create(env, settings);
        if (jobName != null && !jobName.isBlank()) {
            tableEnv.getConfig().getConfiguration().setString("pipeline.name", jobName);
        }
        StatementSet statementSet = tableEnv.createStatementSet();

        boolean hasInsert = false;
        for (String statement : splitStatements(sql)) {
            String normalized = statement.trim();
            if (normalized.isEmpty()) {
                continue;
            }
            String upper = normalized.toUpperCase(Locale.ROOT);
            if (upper.startsWith("SET ")) {
                applySet(tableEnv, normalized);
            } else if (upper.startsWith("INSERT ")) {
                statementSet.addInsertSql(normalized);
                hasInsert = true;
            } else {
                tableEnv.executeSql(normalized);
            }
        }

        if (!hasInsert) {
            throw new IllegalArgumentException("Flink SQL must contain at least one INSERT statement");
        }
        statementSet.execute();
    }

    private static Map<String, String> parseArgs(String[] args) {
        Map<String, String> parameters = new HashMap<>();
        for (int i = 0; i < args.length; i++) {
            String arg = args[i];
            if (!arg.startsWith("--")) {
                continue;
            }
            String key = arg.substring(2);
            String value = "true";
            if (i + 1 < args.length && !args[i + 1].startsWith("--")) {
                value = args[++i];
            }
            parameters.put(key, value);
        }
        return parameters;
    }

    private static int parseInt(String value, int defaultValue) {
        if (value == null || value.isBlank()) {
            return defaultValue;
        }
        return Integer.parseInt(value);
    }

    private static void applySet(StreamTableEnvironment tableEnv, String statement) {
        String expression = statement.substring(3).trim();
        int eqIndex = expression.indexOf('=');
        if (eqIndex < 0) {
            throw new IllegalArgumentException("Invalid SET statement: " + statement);
        }
        String key = stripQuotes(expression.substring(0, eqIndex).trim());
        String value = stripQuotes(expression.substring(eqIndex + 1).trim());
        tableEnv.getConfig().getConfiguration().setString(key, value);
    }

    private static String stripQuotes(String value) {
        String result = value;
        if (result.endsWith(";")) {
            result = result.substring(0, result.length() - 1).trim();
        }
        if ((result.startsWith("'") && result.endsWith("'")) || (result.startsWith("\"") && result.endsWith("\""))) {
            return result.substring(1, result.length() - 1);
        }
        return result;
    }

    private static List<String> splitStatements(String sql) {
        List<String> statements = new ArrayList<>();
        StringBuilder current = new StringBuilder();
        boolean singleQuoted = false;
        boolean doubleQuoted = false;
        boolean lineComment = false;

        for (int i = 0; i < sql.length(); i++) {
            char ch = sql.charAt(i);
            char next = i + 1 < sql.length() ? sql.charAt(i + 1) : '\0';

            if (lineComment) {
                current.append(ch);
                if (ch == '\n') {
                    lineComment = false;
                }
                continue;
            }
            if (!singleQuoted && !doubleQuoted && ch == '-' && next == '-') {
                lineComment = true;
                current.append(ch);
                continue;
            }
            if (!doubleQuoted && ch == '\'' && !isEscaped(sql, i)) {
                singleQuoted = !singleQuoted;
            } else if (!singleQuoted && ch == '"' && !isEscaped(sql, i)) {
                doubleQuoted = !doubleQuoted;
            }

            if (!singleQuoted && !doubleQuoted && ch == ';') {
                statements.add(current.toString());
                current.setLength(0);
            } else {
                current.append(ch);
            }
        }

        if (!current.toString().trim().isEmpty()) {
            statements.add(current.toString());
        }
        return statements;
    }

    private static boolean isEscaped(String value, int index) {
        int slashCount = 0;
        for (int i = index - 1; i >= 0 && value.charAt(i) == '\\'; i--) {
            slashCount++;
        }
        return slashCount % 2 == 1;
    }
}
