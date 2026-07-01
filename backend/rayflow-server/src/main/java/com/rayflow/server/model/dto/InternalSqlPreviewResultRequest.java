package com.rayflow.server.model.dto;

import jakarta.validation.constraints.NotNull;
import lombok.Data;

import java.util.List;
import java.util.Map;

@Data
public class InternalSqlPreviewResultRequest {

    @NotNull
    private Boolean success;

    private String previewType;

    private List<FlinkSqlPreviewResponse.ColumnInfo> columns;

    private List<Map<String, Object>> data;

    private Boolean truncated = false;

    private String errorMessage;
}
