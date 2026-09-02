package com.rayflow.server.model.request.flink;

import com.rayflow.server.model.response.flink.FlinkSqlDraftComparisonDocument;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
public class FlinkJobBaselineRequest {
    @NotBlank(message = "基线名称不能为空")
    @Size(max = 128, message = "基线名称不能超过 128 字符")
    private String baselineName;
    @Size(max = 256, message = "源文件名不能超过 256 字符")
    private String sourceFileName;
    @NotNull(message = "生产作业定义不能为空")
    private FlinkSqlDraftComparisonDocument document;
}
