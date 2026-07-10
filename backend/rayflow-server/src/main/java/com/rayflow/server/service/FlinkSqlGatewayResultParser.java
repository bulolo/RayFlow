package com.rayflow.server.service;

import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Component
public class FlinkSqlGatewayResultParser {

    @SuppressWarnings("unchecked")
    public List<QueryColumn> parseColumns(Map<String, Object> page) {
        List<QueryColumn> columns = new ArrayList<>();
        if (page == null) {
            return columns;
        }

        Object resultSchemaObj = page.get("resultSchema");
        if (resultSchemaObj instanceof Map<?, ?> resultSchema) {
            Object columnsObj = resultSchema.get("columns");
            if (columnsObj instanceof List<?> resultColumns) {
                for (Object item : resultColumns) {
                    if (item instanceof Map<?, ?> column) {
                        columns.add(new QueryColumn(
                                stringValue(column.get("name")),
                                firstNonBlank(extractColumnType(column.get("logicalType")), stringValue(column.get("type")), "STRING")
                        ));
                    }
                }
            }
        }
        if (!columns.isEmpty()) {
            return columns;
        }

        Map<String, Object> results = (Map<String, Object>) page.get("results");
        Object resultColumnsObj = results == null ? null : results.get("columns");
        if (resultColumnsObj instanceof List<?> resultColumns) {
            for (Object item : resultColumns) {
                if (item instanceof Map<?, ?> column) {
                    columns.add(new QueryColumn(
                            stringValue(column.get("name")),
                            firstNonBlank(extractColumnType(column.get("logicalType")), stringValue(column.get("type")), "STRING")
                    ));
                }
            }
        }
        if (!columns.isEmpty()) {
            return columns;
        }

        Object dataObj = results == null ? null : results.get("data");
        if (dataObj instanceof List<?> data && !data.isEmpty()) {
            Object first = data.get(0);
            if (first instanceof Map<?, ?> rowMap) {
                Object fieldsObj = rowMap.get("fields");
                if (fieldsObj instanceof List<?> fields) {
                    for (int i = 0; i < fields.size(); i++) {
                        columns.add(new QueryColumn("column_" + (i + 1), "STRING"));
                    }
                }
            }
        }
        return columns;
    }

    public Map<String, Object> parseRow(Object item, List<QueryColumn> columns) {
        List<?> fields = null;
        if (item instanceof Map<?, ?> rowMap) {
            Object fieldsObj = rowMap.get("fields");
            if (fieldsObj instanceof List<?> fieldList) {
                fields = fieldList;
            }
        } else if (item instanceof List<?> fieldList) {
            fields = fieldList;
        }

        Map<String, Object> row = new LinkedHashMap<>();
        if (fields == null) {
            row.put("value", normalizeValue(item));
            return row;
        }
        for (int i = 0; i < fields.size(); i++) {
            String name = i < columns.size() && columns.get(i).name() != null && !columns.get(i).name().isBlank()
                    ? columns.get(i).name()
                    : "column_" + (i + 1);
            row.put(name, normalizeValue(fields.get(i)));
        }
        return row;
    }

    public String extractNextResultToken(Map<String, Object> page) {
        if (page == null) {
            return null;
        }
        Object nextToken = page.get("nextResultUri");
        if (nextToken instanceof String uri && !uri.isBlank()) {
            int slash = uri.lastIndexOf('/');
            return slash >= 0 ? uri.substring(slash + 1) : uri;
        }
        Object token = page.get("nextToken");
        return token == null ? null : String.valueOf(token);
    }

    private String extractColumnType(Object logicalType) {
        if (logicalType == null) {
            return null;
        }
        if (logicalType instanceof Map<?, ?> logicalTypeMap) {
            Object type = logicalTypeMap.get("type");
            return type == null ? logicalTypeMap.toString() : String.valueOf(type);
        }
        return String.valueOf(logicalType);
    }

    private Object normalizeValue(Object value) {
        if (value == null || value instanceof Number || value instanceof Boolean || value instanceof CharSequence) {
            return value;
        }
        return String.valueOf(value);
    }

    private String firstNonBlank(String... values) {
        for (String value : values) {
            if (value != null && !value.isBlank()) {
                return value;
            }
        }
        return null;
    }

    private String stringValue(Object value) {
        return value == null ? null : String.valueOf(value);
    }

    public record QueryColumn(String name, String type) {}
}
