package com.rayflow.server.model.response.resource;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;
import java.util.Map;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class PaimonTablePreviewResponse {
    private String databaseName;
    private String tableName;
    private List<Column> columns;
    private List<Map<String, Object>> data;
    private Boolean truncated;

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class Column {
        private String name;
        private String type;
    }
}
