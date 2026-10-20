package com.rayflow.server.model.request.job;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
@io.swagger.v3.oas.annotations.media.Schema(name = "JobGroupPathRequest")
public class JobGroupPathRequest {

    @NotBlank(message = "作业目录不能为空")
    @Size(max = 128, message = "作业目录不能超过 128 字符")
    private String jobGroup;
}
