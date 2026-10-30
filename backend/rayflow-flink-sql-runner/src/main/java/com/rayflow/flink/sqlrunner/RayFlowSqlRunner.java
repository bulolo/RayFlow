package com.rayflow.flink.sqlrunner;

import org.apache.flink.streaming.api.datastream.DataStream;
import org.apache.flink.streaming.api.environment.StreamExecutionEnvironment;
import org.apache.flink.table.api.EnvironmentSettings;
import org.apache.flink.table.api.Schema;
import org.apache.flink.table.api.StatementSet;
import org.apache.flink.table.api.Table;
import org.apache.flink.table.api.TableDescriptor;
import org.apache.flink.table.api.bridge.java.StreamTableEnvironment;
import org.apache.flink.table.catalog.ResolvedSchema;
import org.apache.flink.types.Row;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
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
        String sqlFile = parameters.get("sql-file");
        if ((encodedSql == null || encodedSql.isBlank()) && (sqlFile == null || sqlFile.isBlank())) {
            throw new IllegalArgumentException("--sql-base64 or --sql-file is required");
        }

        String sql = sqlFile != null && !sqlFile.isBlank()
                ? readSqlFile(sqlFile)
                : new String(Base64.getUrlDecoder().decode(encodedSql), StandardCharsets.UTF_8);
        String encodedJobName = parameters.get("job-name-base64");
        String jobName = encodedJobName == null || encodedJobName.isBlank()
                ? null
                : new String(Base64.getUrlDecoder().decode(encodedJobName), StandardCharsets.UTF_8);

        if (Boolean.parseBoolean(parameters.getOrDefault("preview", "false"))) {
            executePreview(sql, jobName, parameters);
            return;
        }

        String paimonStartupMode = parameters.get("paimon-startup-mode");
        if (paimonStartupMode != null && !paimonStartupMode.isBlank()) {
            sql = prependPaimonStartupStatements(sql, paimonStartupMode,
                    parameters.get("paimon-startup-timestamp-millis"), parameters.get("paimon-startup-snapshot-id"));
        }

        StreamExecutionEnvironment env = StreamExecutionEnvironment.getExecutionEnvironment();
        int parallelism = parseInt(parameters.get("parallelism"), 1);
        if (parallelism > 0) {
            env.setParallelism(parallelism);
        }

        boolean isBatch = resolveBatchRuntime(sql, parameters.getOrDefault("runtime-mode", "STREAMING"));
        EnvironmentSettings settings = isBatch
                ? EnvironmentSettings.newInstance().inBatchMode().build()
                : EnvironmentSettings.newInstance().inStreamingMode().build();
        StreamTableEnvironment tableEnv = StreamTableEnvironment.create(env, settings);
        StatementSet statementSet = tableEnv.createStatementSet();

        boolean hasInsert = false;
        for (String statement : splitStatements(sql)) {
            String normalized = normalizeExecutableStatement(statement);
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
        applyPipelineName(tableEnv, jobName);
        statementSet.execute();
    }

    private static String prependPaimonStartupStatements(String sql, String mode, String timestamp, String snapshotId) {
        String normalizedMode = mode.trim().toLowerCase(Locale.ROOT);
        if (!List.of("default", "latest-full", "latest", "from-timestamp", "from-snapshot", "from-snapshot-full").contains(normalizedMode)) {
            throw new IllegalArgumentException("Unsupported Paimon startup mode: " + mode);
        }
        String content = sql == null ? "" : sql.trim();
        if ("default".equals(normalizedMode)) return content;
        StringBuilder statements = new StringBuilder("SET 'scan.mode' = '").append(normalizedMode).append("';");
        if (timestamp != null && !timestamp.isBlank()) {
            long timestampMillis = Long.parseLong(timestamp);
            if (timestampMillis < 0) throw new IllegalArgumentException("Paimon startup timestamp must be non-negative");
            statements.append("\nSET 'scan.timestamp-millis' = '").append(timestampMillis).append("';");
        }
        if (snapshotId != null && !snapshotId.isBlank()) {
            long id = Long.parseLong(snapshotId);
            if (id < 1) throw new IllegalArgumentException("Paimon snapshot ID must be greater than zero");
            statements.append("\nSET 'scan.snapshot-id' = '").append(id).append("';");
        }
        return content.isEmpty() ? statements.toString() : statements + "\n\n" + content;
    }

    private static String readSqlFile(String sqlFile) {
        try {
            return Files.readString(Path.of(sqlFile), StandardCharsets.UTF_8);
        } catch (Exception e) {
            throw new IllegalArgumentException("Failed to read SQL file: " + sqlFile + ", " + e.getMessage(), e);
        }
    }

    static void executePreview(String sql, String jobName, Map<String, String> parameters) {
        int previewLimit = Math.max(parseInt(parameters.get("preview-limit"), 50), 1);
        PreviewChannel channel = new PreviewChannel(
                decodeOptional(parameters.get("preview-callback-url-base64")),
                decodeOptional(parameters.get("preview-callback-token-base64")));
        try {
            StreamExecutionEnvironment env = StreamExecutionEnvironment.getExecutionEnvironment();
            int parallelism = Math.max(parseInt(parameters.get("parallelism"), 1), 1);
            env.setParallelism(parallelism);

            boolean streamingPreview = !resolveBatchRuntime(
                    sql,
                    parameters.getOrDefault("preview-runtime-mode", "BATCH"));
            EnvironmentSettings settings = streamingPreview
                    ? EnvironmentSettings.newInstance().inStreamingMode().build()
                    : EnvironmentSettings.newInstance().inBatchMode().build();
            StreamTableEnvironment tableEnv = StreamTableEnvironment.create(env, settings);

            List<String> statements = splitStatements(sql);
            if (statements.isEmpty()) {
                throw new IllegalArgumentException("Preview SQL is empty");
            }

            String insertStatement = null;
            String queryStatement = null;
            for (int index = 0; index < statements.size(); index++) {
                String statement = statements.get(index);
                String normalized = normalizeExecutableStatement(statement);
                if (normalized.isEmpty()) {
                    continue;
                }
                String upper = normalized.toUpperCase(Locale.ROOT);
                if (upper.startsWith("SET ")) {
                    applySet(tableEnv, normalized);
                } else if (upper.startsWith("INSERT ")) {
                    if (insertStatement != null) {
                        throw new IllegalArgumentException("Preview mode only supports a single INSERT statement");
                    }
                    insertStatement = normalized;
                } else if (isPreviewQueryLike(normalized)) {
                    if (index != statements.size() - 1) {
                        throw new IllegalArgumentException("Preview query statement must be the last SQL statement");
                    }
                    if (queryStatement != null) {
                        throw new IllegalArgumentException("Preview mode only supports a single query statement");
                    }
                    queryStatement = normalized;
                } else {
                    tableEnv.executeSql(normalized);
                }
            }

            // Use the explicitly selected preview parallelism instead of cluster defaults.
            tableEnv.getConfig().getConfiguration().setString(
                    "table.exec.resource.default-parallelism", String.valueOf(parallelism));

            if (insertStatement != null && queryStatement != null) {
                throw new IllegalArgumentException("Preview mode does not support mixing query preview and INSERT preview in one request");
            }

            String querySql;
            String previewType;
            if (insertStatement != null) {
                applyPipelineName(tableEnv, jobName);
                executeInsertPreview(tableEnv, insertStatement, previewLimit, channel);
                return;
            } else if (queryStatement != null) {
                querySql = queryStatement;
                previewType = "TABLE";
            } else {
                throw new IllegalArgumentException("Preview mode requires a query statement or one INSERT INTO ... SELECT ... statement");
            }

            applyPipelineName(tableEnv, jobName);
            collectTableResult(env, tableEnv, querySql, previewLimit, previewType, jobName, channel, streamingPreview);
        } catch (Exception e) {
            throw new RuntimeException("Failed to execute preview SQL: " + e.getMessage(), e);
        }
    }

    private static void applyPipelineName(StreamTableEnvironment tableEnv, String jobName) {
        if (jobName != null && !jobName.isBlank()) {
            tableEnv.getConfig().getConfiguration().setString("pipeline.name", jobName);
        }
    }

    private static void collectTableResult(
            StreamExecutionEnvironment env,
            StreamTableEnvironment tableEnv,
            String querySql,
            int previewLimit,
            String previewType,
            String jobName,
            PreviewChannel channel,
            boolean streamingPreview
    ) throws Exception {
        if (!isTableQueryStatement(querySql)) {
            throw new IllegalArgumentException("Preview result pull only supports SELECT / WITH / VALUES / TABLE");
        }
        collectTableQueryResult(env, tableEnv, querySql, previewLimit, previewType, jobName, channel, streamingPreview);
    }

    private static void collectTableQueryResult(
            StreamExecutionEnvironment env,
            StreamTableEnvironment tableEnv,
            String querySql,
            int previewLimit,
            String previewType,
            String jobName,
            PreviewChannel channel,
            boolean streamingPreview
    ) throws Exception {
        Table queryTable = tableEnv.sqlQuery(querySql);
        if (!streamingPreview) queryTable = queryTable.fetch(previewLimit + 1);
        ResolvedSchema schema = queryTable.getResolvedSchema();
        List<PreviewResultColumn> columns = new ArrayList<>();
        List<String> columnNames = schema.getColumnNames();
        List<?> columnTypes = schema.getColumnDataTypes();
        for (int i = 0; i < columnNames.size(); i++) {
            columns.add(new PreviewResultColumn(columnNames.get(i), String.valueOf(columnTypes.get(i))));
        }
        Map<String, Integer> columnIndexes = new HashMap<>();
        for (int i = 0; i < columnNames.size(); i++) {
            columnIndexes.put(columnNames.get(i), i);
        }
        List<Integer> primaryKeyIndexes = schema.getPrimaryKey()
                .map(key -> key.getColumns().stream().map(columnIndexes::get).filter(java.util.Objects::nonNull).toList())
                .orElseGet(List::of);

        DataStream<Row> previewStream = tableEnv.toChangelogStream(queryTable);
        previewStream
                .addSink(new PreviewCollectSink<Row>(previewLimit, previewType, columns, primaryKeyIndexes, null,
                        channel.url(), channel.token()))
                .name("rayflow-preview-sink")
                .setParallelism(1);
        env.execute(jobName == null || jobName.isBlank() ? "rayflow-sql-preview" : jobName);
    }

    private static void executeInsertPreview(
            StreamTableEnvironment tableEnv,
            String insertStatement,
            int previewLimit,
            PreviewChannel channel
    ) {
        InsertTarget target = findInsertTarget(insertStatement);
        if (target == null) {
            throw new IllegalArgumentException("INSERT preview requires INSERT INTO or INSERT OVERWRITE with a target table");
        }

        ResolvedSchema targetSchema;
        try {
            targetSchema = tableEnv.from(target.identifier()).getResolvedSchema();
        } catch (Exception e) {
            throw new IllegalArgumentException("Unable to resolve INSERT target table " + target.identifier(), e);
        }

        String previewTable = "__rayflow_preview_sink";
        tableEnv.createTemporaryTable(
                previewTable,
                TableDescriptor.forConnector(PreviewDynamicTableSinkFactory.IDENTIFIER)
                        .schema(Schema.newBuilder().fromResolvedSchema(targetSchema).build())
                        .option(PreviewDynamicTableSinkFactory.LIMIT, previewLimit)
                        .option(PreviewDynamicTableSinkFactory.PREVIEW_TYPE, "SINK_TABLE")
                        .option(PreviewDynamicTableSinkFactory.CALLBACK_URL, channel.url())
                        .option(PreviewDynamicTableSinkFactory.CALLBACK_TOKEN, channel.token())
                        .build()
        );

        String rewritten = insertStatement.substring(0, target.start())
                + previewTable
                + insertStatement.substring(target.end());
        tableEnv.executeSql(rewritten);
    }

    static String rewriteInsertTargetForPreview(String statement, String previewTable) {
        InsertTarget target = findInsertTarget(statement);
        if (target == null) {
            throw new IllegalArgumentException("INSERT preview requires INSERT INTO or INSERT OVERWRITE with a target table");
        }
        return statement.substring(0, target.start()) + previewTable + statement.substring(target.end());
    }

    private static String decodeOptional(String encoded) {
        return encoded == null || encoded.isBlank() ? ""
                : new String(Base64.getUrlDecoder().decode(encoded), StandardCharsets.UTF_8);
    }

    private record PreviewChannel(String url, String token) {}

    private static InsertTarget findInsertTarget(String statement) {
        String normalized = normalizeExecutableStatement(statement);
        int cursor = skipWhitespace(normalized, 0);
        if (!matchesKeyword(normalized, cursor, "INSERT")) {
            return null;
        }
        cursor = skipWhitespace(normalized, cursor + "INSERT".length());
        if (matchesKeyword(normalized, cursor, "INTO")) {
            cursor = skipWhitespace(normalized, cursor + "INTO".length());
        } else if (matchesKeyword(normalized, cursor, "OVERWRITE")) {
            cursor = skipWhitespace(normalized, cursor + "OVERWRITE".length());
        } else {
            return null;
        }
        if (matchesKeyword(normalized, cursor, "TABLE")) {
            cursor = skipWhitespace(normalized, cursor + "TABLE".length());
        }
        int start = cursor;
        boolean quoted = false;
        while (cursor < normalized.length()) {
            char c = normalized.charAt(cursor);
            if (c == '`') {
                if (quoted && cursor + 1 < normalized.length() && normalized.charAt(cursor + 1) == '`') {
                    cursor += 2;
                    continue;
                }
                quoted = !quoted;
                cursor++;
                continue;
            }
            if (!quoted && !(Character.isLetterOrDigit(c) || c == '_' || c == '$' || c == '.')) {
                break;
            }
            cursor++;
        }
        if (cursor == start || quoted) {
            return null;
        }
        return new InsertTarget(start, cursor, normalized.substring(start, cursor));
    }

    private static int skipWhitespace(String value, int index) {
        int cursor = index;
        while (cursor < value.length() && Character.isWhitespace(value.charAt(cursor))) {
            cursor++;
        }
        return cursor;
    }

    private record InsertTarget(int start, int end, String identifier) {}

    private static boolean matchesKeyword(String statement, int index, String keyword) {
        if (index + keyword.length() > statement.length()) {
            return false;
        }
        String slice = statement.substring(index, index + keyword.length());
        if (!slice.equalsIgnoreCase(keyword)) {
            return false;
        }
        boolean leftBoundary = index == 0 || !Character.isLetterOrDigit(statement.charAt(index - 1));
        int end = index + keyword.length();
        boolean rightBoundary = end >= statement.length() || !Character.isLetterOrDigit(statement.charAt(end));
        return leftBoundary && rightBoundary;
    }

    private static boolean isPreviewQueryLike(String statement) {
        String type = extractStatementType(statement);
        return "SELECT".equals(type)
                || "WITH".equals(type)
                || "VALUES".equals(type)
                || "TABLE".equals(type);
    }

    static boolean isTableQueryStatement(String statement) {
        return isPreviewQueryLike(normalizeExecutableStatement(statement));
    }

    private static String extractStatementType(String statement) {
        String normalized = statement == null ? "" : statement.trim();
        if (normalized.isEmpty()) {
            return "EMPTY";
        }
        int end = normalized.length();
        for (int i = 0; i < normalized.length(); i++) {
            if (Character.isWhitespace(normalized.charAt(i))) {
                end = i;
                break;
            }
        }
        return normalized.substring(0, Math.max(end, 1)).toUpperCase(Locale.ROOT);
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

    static boolean isRuntimeModeSet(String statement) {
        String normalized = normalizeExecutableStatement(statement);
        if (!normalized.toUpperCase(Locale.ROOT).startsWith("SET ")) {
            return false;
        }
        String expression = normalized.substring(3).trim();
        int eqIndex = expression.indexOf('=');
        if (eqIndex < 0) {
            return false;
        }
        String key = stripQuotes(expression.substring(0, eqIndex).trim());
        return "execution.runtime-mode".equalsIgnoreCase(key);
    }

    static boolean hasRuntimeModeSet(String sql) {
        return splitStatements(sql == null ? "" : sql).stream()
                .map(RayFlowSqlRunner::normalizeExecutableStatement)
                .anyMatch(RayFlowSqlRunner::isRuntimeModeSet);
    }

    static boolean resolveBatchRuntime(String sql, String fallbackRuntimeMode) {
        return hasRuntimeModeSet(sql)
                ? isBatchRuntime(sql)
                : isBatchRuntimeModeArgument(fallbackRuntimeMode);
    }

    static boolean isBatchRuntime(String sql) {
        String runtimeMode = "STREAMING";
        for (String statement : splitStatements(sql == null ? "" : sql)) {
            String normalized = normalizeExecutableStatement(statement);
            if (!isRuntimeModeSet(normalized)) {
                continue;
            }
            String expression = normalized.substring(3).trim();
            int eqIndex = expression.indexOf('=');
            runtimeMode = stripQuotes(expression.substring(eqIndex + 1).trim());
        }
        return "BATCH".equalsIgnoreCase(runtimeMode);
    }

    static boolean isBatchRuntimeModeArgument(String value) {
        if ("BATCH".equalsIgnoreCase(value)) return true;
        if ("STREAMING".equalsIgnoreCase(value)) return false;
        throw new IllegalArgumentException("--runtime-mode must be BATCH or STREAMING");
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

    static String normalizeExecutableStatement(String statement) {
        if (statement == null || statement.isBlank()) {
            return "";
        }
        int index = 0;
        while (index < statement.length()) {
            while (index < statement.length() && Character.isWhitespace(statement.charAt(index))) {
                index++;
            }
            if (index + 1 >= statement.length()) {
                break;
            }
            char current = statement.charAt(index);
            char next = statement.charAt(index + 1);
            if (current == '-' && next == '-') {
                index += 2;
                while (index < statement.length() && statement.charAt(index) != '\n') {
                    index++;
                }
                continue;
            }
            if (current == '/' && next == '*') {
                int commentEnd = statement.indexOf("*/", index + 2);
                if (commentEnd < 0) {
                    return "";
                }
                index = commentEnd + 2;
                continue;
            }
            break;
        }
        return statement.substring(index).trim();
    }

    static List<String> splitStatements(String sql) {
        List<String> statements = new ArrayList<>();
        StringBuilder current = new StringBuilder();
        boolean singleQuoted = false;
        boolean doubleQuoted = false;
        boolean lineComment = false;
        boolean blockComment = false;

        for (int i = 0; i < sql.length(); i++) {
            char ch = sql.charAt(i);
            char next = i + 1 < sql.length() ? sql.charAt(i + 1) : '\0';

            if (blockComment) {
                current.append(ch);
                if (ch == '*' && next == '/') {
                    current.append(next);
                    i++;
                    blockComment = false;
                }
                continue;
            }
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
            if (!singleQuoted && !doubleQuoted && ch == '/' && next == '*') {
                blockComment = true;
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
