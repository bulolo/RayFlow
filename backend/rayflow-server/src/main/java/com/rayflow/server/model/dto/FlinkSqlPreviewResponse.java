package com.rayflow.server.model.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;
import java.util.Map;

/**
 * Flink SQL 预览调试响应 DTO
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class FlinkSqlPreviewResponse {

    /** 结果集列定义 */
    private List<ColumnInfo> columns;

    /** 结果数据矩阵（每行以 key-value 映射表示） */
    private List<Map<String, Object>> data;

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ColumnInfo {
        private String name;
        private String type;
    }
}
