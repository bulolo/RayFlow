package com.rayflow.server.service.submit;

import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.PaimonCatalog;
import com.rayflow.server.model.constants.PaimonCdcActions;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/** Extracts table-level lineage from Paimon CDC Action arguments when both sides are explicit. */
final class PaimonActionLineageExtractor {
    private static final String PAIMON_ACTION_MAIN_CLASS = "org.apache.paimon.flink.action.FlinkActions";
    private static final Pattern LITERAL_TABLE_NAME = Pattern.compile("[\\p{L}\\p{N}_$-]+");
    private static final Map<String, String> DATABASE_SYNC_SOURCE_OPTIONS = Map.of(
            "mongodb_sync_database", "mongodb_conf",
            "mysql_sync_database", "mysql_conf");

    private PaimonActionLineageExtractor() { }

    static boolean supports(Job job) {
        return job != null
                && "JAR".equalsIgnoreCase(job.getJobType())
                && PAIMON_ACTION_MAIN_CLASS.equals(job.getMainClass() == null ? "" : job.getMainClass().trim())
                && (DATABASE_SYNC_SOURCE_OPTIONS.containsKey(PaimonCdcActions.actionName(job.getArgs()))
                    || Set.of("mongodb_sync_table", "mysql_sync_table", "kafka_sync_database", "kafka_sync_table")
                            .contains(PaimonCdcActions.actionName(job.getArgs())));
    }

    static List<FlinkSqlLineageExtractor.Edge> extract(Job job, List<PaimonCatalog> catalogs) {
        return extract(job, catalogs, Map.of());
    }

    static List<FlinkSqlLineageExtractor.Edge> extract(
            Job job, List<PaimonCatalog> catalogs, Map<String, String> sourceTableNamesByKafkaTopic) {
        if (!supports(job)) return List.of();
        String action = PaimonCdcActions.actionName(job.getArgs());
        String[] tokens = K8sFlinkDeploymentManifestBuilder.splitArgs(job.getArgs());
        Map<String, List<String>> options = options(tokens);
        String targetCatalog = targetCatalog(options, catalogs);
        if (action.startsWith("kafka_sync_")) return extractKafkaSync(action, options, targetCatalog, sourceTableNamesByKafkaTopic);
        return DATABASE_SYNC_SOURCE_OPTIONS.containsKey(action)
                ? extractDatabaseSync(action, options, targetCatalog)
                : extractTableSync(action, options, targetCatalog);
    }

    private static List<FlinkSqlLineageExtractor.Edge> extractKafkaSync(
            String action, Map<String, List<String>> options, String targetCatalog,
            Map<String, String> sourceTableNamesByKafkaTopic) {
        String targetDatabase = singleOption(options, "--database");
        if (!hasText(targetDatabase)) return List.of();

        Map<String, List<String>> kafkaConfig = repeatedKeyValueLists(options, "--kafka_conf");
        List<String> topics = new ArrayList<>();
        kafkaConfig.getOrDefault("topic", List.of()).stream()
                .flatMap(value -> Arrays.stream(value.split(";", -1)))
                .map(String::trim).filter(PaimonActionLineageExtractor::hasText)
                .forEach(topics::add);
        List<String> topicPatterns = kafkaConfig.getOrDefault("topic-pattern", List.of()).stream()
                .map(String::trim).filter(PaimonActionLineageExtractor::hasText).toList();
        if (topics.isEmpty() && topicPatterns.isEmpty()) return List.of();

        boolean databaseSync = "kafka_sync_database".equals(action);
        List<FlinkSqlLineageExtractor.Edge> edges = new ArrayList<>();
        if (databaseSync) {
            for (String topic : topics.stream().distinct().toList()) {
                String targetTable = targetTableForKafkaTopic(topic, targetDatabase, options, sourceTableNamesByKafkaTopic);
                if (!hasText(targetTable)) continue;
                edges.add(new FlinkSqlLineageExtractor.Edge(
                        "kafka://" + topic,
                        targetIdentifier(targetCatalog, targetDatabase, targetTable),
                        1,
                        "Kafka"));
            }
            // A topic pattern can contain many tables; without an explicit table mapping it cannot
            // identify concrete Paimon targets, so do not invent a wildcard table edge.
        } else {
            String targetTable = singleOption(options, "--table");
            if (!hasText(targetTable)) return List.of();
            String target = targetIdentifier(targetCatalog, targetDatabase, targetTable);
            topics.stream().distinct().forEach(topic -> edges.add(new FlinkSqlLineageExtractor.Edge(
                    "kafka://" + topic, target, 1, "Kafka")));
            topicPatterns.stream().distinct().forEach(pattern -> edges.add(new FlinkSqlLineageExtractor.Edge(
                    "kafka-topic-pattern:" + pattern, target, 1, "Kafka")));
        }
        return List.copyOf(edges);
    }

    private static String targetTableForKafkaTopic(
            String topic, String targetDatabase, Map<String, List<String>> options,
            Map<String, String> sourceTableNamesByKafkaTopic) {
        String prefix = "ods_" + targetDatabase + "_";
        if (!topic.regionMatches(true, 0, prefix, 0, prefix.length())) return null;
        String sourceTable = topic.substring(prefix.length());
        if (!LITERAL_TABLE_NAME.matcher(sourceTable).matches()) return null;

        Map<String, String> mappings = new LinkedHashMap<>();
        for (String mapping : options.getOrDefault("--table_mapping", List.of())) {
            int separator = mapping.indexOf('=');
            if (separator > 0) mappings.put(mapping.substring(0, separator).trim().toLowerCase(Locale.ROOT),
                    mapping.substring(separator + 1).trim());
        }
        String mapped = mappings.get(sourceTable.toLowerCase(Locale.ROOT));
        if (hasText(mapped)) return mapped;

        String tablePrefix = valueOrEmpty(singleOption(options, "--table_prefix"));
        String tableSuffix = valueOrEmpty(singleOption(options, "--table_suffix"));
        String actualSourceTableName = sourceTableNamesByKafkaTopic.get(topic.toLowerCase(Locale.ROOT));
        String targetSourceTable = hasText(actualSourceTableName)
                ? actualSourceTableName : sourceTable.toUpperCase(Locale.ROOT);
        return tablePrefix + targetSourceTable + tableSuffix;
    }

    private static List<FlinkSqlLineageExtractor.Edge> extractDatabaseSync(
            String action, Map<String, List<String>> options, String targetCatalog) {
        String targetDatabase = singleOption(options, "--database");
        String sourceConfigOption = DATABASE_SYNC_SOURCE_OPTIONS.get(action);
        Map<String, String> sourceConfig = repeatedKeyValues(options, "--" + sourceConfigOption);
        String sourceDatabase = sourceConfig.get(action.startsWith("mysql_") ? "database-name" : "database");
        List<String> sourceTables = exactTableList(singleOption(options, "--including_tables"));
        if (!hasText(targetDatabase) || !hasText(sourceDatabase) || sourceTables.isEmpty()) return List.of();

        List<String> exclusions = exactTableList(singleOption(options, "--excluding_tables"));
        if (hasText(singleOption(options, "--excluding_tables")) && exclusions.isEmpty()) return List.of();
        Set<String> excluded = new LinkedHashSet<>(exclusions);
        String prefix = valueOrEmpty(singleOption(options, "--table_prefix"));
        String suffix = valueOrEmpty(singleOption(options, "--table_suffix"));
        List<FlinkSqlLineageExtractor.Edge> edges = new ArrayList<>();
        String sourceSystem = action.startsWith("mysql_") ? "mysql" : "mongodb";
        for (String table : sourceTables) {
            if (excluded.contains(table)) continue;
            edges.add(new FlinkSqlLineageExtractor.Edge(
                    sourceIdentifier(sourceSystem, sourceDatabase, table),
                    targetIdentifier(targetCatalog, targetDatabase, prefix + table + suffix),
                    1,
                    sourceLabel(sourceSystem)));
        }
        return List.copyOf(edges);
    }

    private static List<FlinkSqlLineageExtractor.Edge> extractTableSync(
            String action, Map<String, List<String>> options, String targetCatalog) {
        String targetDatabase = singleOption(options, "--database");
        String targetTable = singleOption(options, "--table");
        boolean mysql = action.startsWith("mysql_");
        Map<String, String> sourceConfig = repeatedKeyValues(options, mysql ? "--mysql_conf" : "--mongodb_conf");
        String sourceDatabase = sourceConfig.get(mysql ? "database-name" : "database");
        String sourceTablesValue = sourceConfig.get(mysql ? "table-name" : "collection");
        List<String> sourceTables = exactTableList(sourceTablesValue);
        if (!hasText(targetDatabase) || !hasText(targetTable) || !hasText(sourceDatabase) || sourceTables.isEmpty()) {
            return List.of();
        }
        String sourceSystem = mysql ? "mysql" : "mongodb";
        return sourceTables.stream()
                .map(table -> new FlinkSqlLineageExtractor.Edge(
                        sourceIdentifier(sourceSystem, sourceDatabase, table),
                        targetIdentifier(targetCatalog, targetDatabase, targetTable),
                        1,
                        sourceLabel(sourceSystem)))
                .toList();
    }

    private static String sourceLabel(String sourceSystem) {
        return "mysql".equals(sourceSystem) ? "MySQL" : "MongoDB";
    }

    private static String sourceIdentifier(String sourceSystem, String database, String table) {
        // MongoDB/MySQL Action sources are not Flink catalogs; keep their connector and namespace explicit.
        return sourceSystem + "://" + database + "/" + table;
    }

    private static String targetCatalog(Map<String, List<String>> options, List<PaimonCatalog> catalogs) {
        String warehouse = singleOption(options, "--warehouse");
        if (!hasText(warehouse) || catalogs == null) return null;
        List<String> matches = catalogs.stream()
                .filter(catalog -> warehouse.trim().equals(catalog.getWarehouse() == null ? "" : catalog.getWarehouse().trim()))
                .map(PaimonCatalog::getCatalogName)
                .filter(PaimonActionLineageExtractor::hasText)
                .distinct()
                .toList();
        return matches.size() == 1 ? matches.get(0) : null;
    }

    private static String targetIdentifier(String catalog, String database, String table) {
        return (hasText(catalog) ? catalog.trim() + "." : "") + database + "." + table;
    }

    private static Map<String, List<String>> options(String[] tokens) {
        Map<String, List<String>> options = new LinkedHashMap<>();
        for (int i = 0; i < tokens.length; i++) {
            String token = tokens[i];
            if (!token.startsWith("--") || token.length() == 2 || i + 1 >= tokens.length) continue;
            options.computeIfAbsent(token, ignored -> new ArrayList<>()).add(tokens[++i]);
        }
        return options;
    }

    private static String singleOption(Map<String, List<String>> options, String name) {
        List<String> values = options.get(name);
        return values == null || values.isEmpty() ? null : values.get(values.size() - 1).trim();
    }

    private static Map<String, String> repeatedKeyValues(Map<String, List<String>> options, String name) {
        Map<String, String> values = new LinkedHashMap<>();
        for (String value : options.getOrDefault(name, List.of())) {
            int separator = value.indexOf('=');
            if (separator <= 0) continue;
            values.put(value.substring(0, separator).trim().toLowerCase(Locale.ROOT), value.substring(separator + 1).trim());
        }
        return values;
    }

    private static Map<String, List<String>> repeatedKeyValueLists(Map<String, List<String>> options, String name) {
        Map<String, List<String>> values = new LinkedHashMap<>();
        for (String value : options.getOrDefault(name, List.of())) {
            int separator = value.indexOf('=');
            if (separator <= 0) continue;
            values.computeIfAbsent(value.substring(0, separator).trim().toLowerCase(Locale.ROOT), ignored -> new ArrayList<>())
                    .add(value.substring(separator + 1).trim());
        }
        return values;
    }

    private static List<String> exactTableList(String value) {
        if (!hasText(value)) return List.of();
        List<String> tables = Arrays.stream(value.split("\\|", -1)).map(String::trim).toList();
        if (tables.stream().anyMatch(table -> !LITERAL_TABLE_NAME.matcher(table).matches())) return List.of();
        return tables.stream().distinct().toList();
    }

    private static String valueOrEmpty(String value) {
        return value == null ? "" : value.trim();
    }

    private static boolean hasText(String value) {
        return value != null && !value.isBlank();
    }
}
