package com.rayflow.server.model.request.project;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
public class ProjectRequest {
    @NotBlank(message = "项目名称不能为空")
    @Size(max = 128, message = "项目名称不能超过 128 字符")
    private String projectName;

    @NotBlank(message = "项目标识不能为空")
    @Pattern(regexp = "[a-z0-9][a-z0-9-]{1,62}", message = "项目标识只能包含小写字母、数字和连字符")
    private String projectKey;

    @Size(max = 2000, message = "项目描述不能超过 2000 字符")
    private String description;
}
