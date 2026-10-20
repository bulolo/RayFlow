package com.rayflow.server.model.request.job;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
@io.swagger.v3.oas.annotations.media.Schema(name = "JobNameRequest")
public class JobNameRequest {

    @NotBlank(message = "作业名称不能为空")
    @Size(max = 256, message = "作业名称不能超过 256 字符")
    @Pattern(regexp = "^[^_]*$", message = "作业名称不能包含下划线 _，请改用短横线，例如 my-text-transform")
    private String jobName;
}
