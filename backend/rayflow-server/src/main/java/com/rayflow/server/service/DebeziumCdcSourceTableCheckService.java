package com.rayflow.server.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Properties;
import java.util.Set;
import java.util.regex.Pattern;

@Service
@RequiredArgsConstructor
public class DebeziumCdcSourceTableCheckService {

    private final ObjectMapper objectMapper;

    public CheckResult check(String connectorClass, String config) {
        try {
            JsonNode root = objectMapper.readTree(config);
            JsonNode cfg = connectorConfigNode(root);
            String cls = firstText(cfg, "connector.class", connectorClass);
            if (!StringUtils.hasText(cls) || !cls.toLowerCase(Locale.ROOT).contains("sqlserver")) {
                return error("不支持的 connector 类型: " + (StringUtils.hasText(cls) ? cls : "-"));
            }

            String tableIncludeList = firstText(cfg, "table.include.list", null);
            if (!StringUtils.hasText(tableIncludeList)) {
                return error("缺少 table.include.list");
            }

            String host = requireText(cfg, "database.hostname");
            int port = parseInt(firstText(cfg, "database.port", "1433"), 1433);
            String user = requireText(cfg, "database.user");
            String password = requireText(cfg, "database.password");
            String database = firstDatabaseName(firstText(cfg, "database.names", firstText(cfg, "database.dbname", null)));
            if (!StringUtils.hasText(database)) {
                return error("缺少 database.names");
            }

            try (Connection connection = openConnection(host, port, database, user, password);
                 Statement statement = connection.createStatement()) {
                Set<TableKey> enabledTables = loadEnabledTables(statement);
                List<String> schemas = loadSchemas(statement);
                List<Map<String, Object>> detail = expandTableIncludeList(tableIncludeList, schemas, enabledTables);
                if (detail.isEmpty()) {
                    return error("未匹配到任何表");
                }
                long enabledCount = detail.stream().filter(row -> Boolean.TRUE.equals(row.get("cdc"))).count();
                String status = enabledCount == detail.size() ? "enabled" : enabledCount == 0 ? "disabled" : "partial";
                return new CheckResult(status, detail);
            }
        } catch (IllegalArgumentException e) {
            return error(e.getMessage());
        } catch (Exception e) {
            return error("连接失败: " + e.getMessage());
        }
    }

    private Connection openConnection(String host, int port, String database, String user, String password) throws Exception {
        String url = "jdbc:sqlserver://" + host + ":" + port + ";databaseName=" + database
                + ";encrypt=false;loginTimeout=5;";
        Properties properties = new Properties();
        properties.setProperty("user", user);
        properties.setProperty("password", password);
        return DriverManager.getConnection(url, properties);
    }

    private Set<TableKey> loadEnabledTables(Statement statement) throws Exception {
        Set<TableKey> tables = new HashSet<>();
        try (ResultSet rs = statement.executeQuery("""
                SELECT s.name AS schema_name, t.name AS table_name
                FROM sys.tables t
                JOIN sys.schemas s ON t.schema_id = s.schema_id
                WHERE t.is_tracked_by_cdc = 1
                """)) {
            while (rs.next()) {
                tables.add(new TableKey(rs.getString("schema_name"), rs.getString("table_name")));
            }
        }
        return tables;
    }

    private List<String> loadSchemas(Statement statement) throws Exception {
        List<String> schemas = new ArrayList<>();
        try (ResultSet rs = statement.executeQuery("SELECT name FROM sys.schemas")) {
            while (rs.next()) {
                schemas.add(rs.getString("name"));
            }
        }
        return schemas;
    }

    private List<Map<String, Object>> expandTableIncludeList(String tableIncludeList, List<String> schemas, Set<TableKey> enabledTables) {
        List<Map<String, Object>> detail = new ArrayList<>();
        for (String rawItem : tableIncludeList.split(",")) {
            String item = rawItem.trim();
            int dotIndex = item.lastIndexOf('.');
            if (dotIndex <= 0 || dotIndex == item.length() - 1) {
                continue;
            }
            String schemaPattern = item.substring(0, dotIndex);
            String tableName = item.substring(dotIndex + 1);
            Pattern pattern = Pattern.compile("^" + schemaPattern + "$", Pattern.CASE_INSENSITIVE);
            List<String> matchedSchemas = schemas.stream().filter(schema -> pattern.matcher(schema).matches()).toList();
            if (matchedSchemas.isEmpty()) {
                matchedSchemas = List.of(schemaPattern);
            }
            for (String schema : matchedSchemas) {
                Map<String, Object> row = new LinkedHashMap<>();
                row.put("schema", schema);
                row.put("table", tableName);
                row.put("cdc", enabledTables.contains(new TableKey(schema, tableName)));
                detail.add(row);
            }
        }
        return detail;
    }

    private String firstText(JsonNode node, String field, String fallback) {
        JsonNode value = node == null ? null : node.get(field);
        if (value != null && !value.isNull()) {
            String text = value.asText();
            if (StringUtils.hasText(text)) {
                return text;
            }
        }
        return fallback;
    }

    private JsonNode connectorConfigNode(JsonNode root) {
        JsonNode nested = root == null ? null : root.get("config");
        return nested != null && nested.isObject() ? nested : root;
    }

    private String requireText(JsonNode node, String field) {
        String value = firstText(node, field, null);
        if (!StringUtils.hasText(value)) {
            throw new IllegalArgumentException("缺少 " + field);
        }
        return value;
    }

    private int parseInt(String value, int fallback) {
        try {
            return Integer.parseInt(value);
        } catch (Exception ignored) {
            return fallback;
        }
    }

    private String firstDatabaseName(String value) {
        if (!StringUtils.hasText(value)) {
            return null;
        }
        return value.split(",")[0].trim();
    }

    private CheckResult error(String message) {
        return new CheckResult("error", List.of(Map.of("error", message)));
    }

    public record CheckResult(String status, List<Map<String, Object>> detail) {
    }

    private record TableKey(String schema, String table) {
        private TableKey {
            schema = schema == null ? "" : schema;
            table = table == null ? "" : table.toUpperCase(Locale.ROOT);
        }
    }
}
