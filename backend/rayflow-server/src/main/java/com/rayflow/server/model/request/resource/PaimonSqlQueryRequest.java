package com.rayflow.server.model.request.resource;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
public class PaimonSqlQueryRequest {

    @NotBlank(message = "SQL 不能为空")
    @Size(max = 10000, message = "SQL 不能超过 10000 个字符")
    private String sql;

    private Integer limit = 100;
}
