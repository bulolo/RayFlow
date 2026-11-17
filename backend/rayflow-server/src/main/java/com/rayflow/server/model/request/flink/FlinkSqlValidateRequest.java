package com.rayflow.server.model.request.flink;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import lombok.Data;

import java.util.Map;

@Data
public class FlinkSqlValidateRequest {

    @NotNull(message = "运行时不能为空")
    private Long clusterId;

    @NotBlank(message = "SQL 内容不能为空")
    private String sql;

    @Pattern(regexp = "BATCH|STREAMING", message = "运行模式不合法")
    private String runtimeMode = "STREAMING";

    private Map<String, String> variables;
}
