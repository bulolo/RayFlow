package com.rayflow.server.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.model.entity.DebeziumCdcJob;
import com.rayflow.server.service.submit.FlinkSqlLineageExtractor;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** Builds source-table to Kafka-topic edges for Debezium jobs with explicit table lists. */
final class DebeziumLineageExtractor {

    private DebeziumLineageExtractor() {}

    static List<FlinkSqlLineageExtractor.Edge> extract(DebeziumCdcJob job, ObjectMapper objectMapper) {
        try {
            JsonNode root = objectMapper.readTree(job.getConfig());
            JsonNode config = root != null && root.path("config").isObject() ? root.path("config") : root;
            String connectorClass = text(config, "connector.class", job.getConnectorClass());
            String connector = connectorClass.toLowerCase(Locale.ROOT);
            String sourceType;
            String databases = text(config, "database.names", text(config, "database.dbname", text(config, "database.include.list", "")));
            String includeKey;
            String topicShape;
            if (connector.contains("mongodb")) {
                sourceType = "MONGODB";
                includeKey = "collection.include.list";
                topicShape = "database-table";
            } else if (connector.contains("mysql") || connector.contains("mariadb")) {
                sourceType = connector.contains("mariadb") ? "MARIADB" : "MYSQL";
                includeKey = "table.include.list";
                topicShape = "database-table";
            } else if (connector.contains("sqlserver")) {
                sourceType = "SQLSERVER";
                includeKey = "table.include.list";
                topicShape = "database-schema-table";
            } else if (connector.contains("postgres")) {
                sourceType = "POSTGRESQL";
                includeKey = "table.include.list";
                topicShape = "schema-table";
            } else if (connector.contains("oracle")) {
                sourceType = "ORACLE";
                includeKey = "table.include.list";
                topicShape = "schema-table";
            } else {
                return List.of();
            }

            String topicPrefix = text(config, "topic.prefix", "");
            String includeList = text(config, includeKey, "");
            if (!StringUtils.hasText(topicPrefix) || !StringUtils.hasText(includeList)
                    || hasTopicRoutingTransform(config)
                    || (StringUtils.hasText(text(config, "topic.naming.strategy", ""))
                    && !text(config, "topic.naming.strategy", "").endsWith("DefaultTopicNamingStrategy"))) {
                return List.of();
            }
            String delimiter = text(config, "topic.delimiter", ".");
            if (!delimiter.matches("[^\\s]{1,16}")) return List.of();

            List<FlinkSqlLineageExtractor.Edge> edges = new ArrayList<>();
            for (String raw : includeList.split(",")) {
                String table = raw.trim();
                if (!isSupportedTableSelection(table, topicShape)) continue;
                String[] parts = table.split("\\.");
                String topic;
                String source;
                switch (topicShape) {
                    case "database-table" -> {
                        if (parts.length != 2) continue;
                        source = sourceType.toLowerCase(Locale.ROOT) + "." + parts[0] + "." + parts[1];
                        topic = topicPrefix + delimiter + parts[0] + delimiter + parts[1];
                    }
                    case "database-schema-table" -> {
                        if (parts.length != 2) continue;
                        String schema = isExactIdentifier(parts[0]) ? parts[0] : "schema-pattern(" + parts[0] + ")";
                        String topicSchema = isExactIdentifier(parts[0]) ? parts[0] : "schema-pattern(" + parts[0] + ")";
                        for (String database : databases.split(",")) {
                            String databaseName = database.trim();
                            if (!databaseName.matches("[A-Za-z0-9_$-]+")) continue;
                            source = "sqlserver." + databaseName + "." + schema + "." + parts[1];
                            topic = topicPrefix + delimiter + databaseName + delimiter + topicSchema + delimiter + parts[1];
                            if (!isExactIdentifier(parts[0])) topic = "topic-pattern:" + topic;
                            edges.add(new FlinkSqlLineageExtractor.Edge(source, topic, 0, sourceType));
                        }
                        continue;
                    }
                    default -> {
                        if (parts.length != 2) continue;
                        source = sourceType.toLowerCase(Locale.ROOT) + "." + parts[0] + "." + parts[1];
                        topic = topicPrefix + delimiter + parts[0] + delimiter + parts[1];
                    }
                }
                edges.add(new FlinkSqlLineageExtractor.Edge(source, topic, 0, sourceType));
            }
            return edges;
        } catch (Exception ignored) {
            return List.of();
        }
    }

    private static boolean hasTopicRoutingTransform(JsonNode config) {
        JsonNode transforms = config.get("transforms");
        if (transforms == null || !transforms.isTextual()) return false;
        for (String name : transforms.asText().split(",")) {
            String type = text(config, "transforms." + name.trim() + ".type", "");
            if (type.endsWith("RegexRouter") || type.endsWith("ByLogicalTableRouter")) return true;
        }
        return false;
    }

    private static boolean isExactTableName(String value) {
        return StringUtils.hasText(value) && value.matches("[A-Za-z0-9_$-]+(\\.[A-Za-z0-9_$-]+)+");
    }

    private static boolean isSupportedTableSelection(String value, String topicShape) {
        if (isExactTableName(value)) return true;
        if (!"database-schema-table".equals(topicShape)) return false;
        String[] parts = value.split("\\.");
        if (parts.length != 2 || !isExactIdentifier(parts[1])) return false;
        try {
            java.util.regex.Pattern.compile(parts[0]);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private static boolean isExactIdentifier(String value) {
        return StringUtils.hasText(value) && value.matches("[A-Za-z0-9_$-]+");
    }

    private static String text(JsonNode node, String key, String fallback) {
        JsonNode value = node == null ? null : node.get(key);
        return value != null && value.isValueNode() && StringUtils.hasText(value.asText()) ? value.asText().trim() : fallback;
    }
}
