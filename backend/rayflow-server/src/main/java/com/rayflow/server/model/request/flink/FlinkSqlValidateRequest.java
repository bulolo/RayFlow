package com.rayflow.server.model.request.flink;

import jakarta.validation.constraints.NotBlank;
import lombok.Data;

@Data
public class FlinkSqlValidateRequest {

    private Long clusterId;

    @NotBlank(message = "SQL 内容不能为空")
    private String sql;
}
