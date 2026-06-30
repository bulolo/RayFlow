package com.rayflow.server.model.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

/**
 * Project create/update request.
 */
@Data
public class ProjectRequest {

    @NotBlank(message = "项目名称不能为空")
    @Size(max = 128, message = "项目名称不能超过 128 字符")
    private String projectName;

    @Pattern(regexp = "flink|fluss|paimon", message = "项目类型不合法")
    private String projectType = "flink";

    private String description;
}
