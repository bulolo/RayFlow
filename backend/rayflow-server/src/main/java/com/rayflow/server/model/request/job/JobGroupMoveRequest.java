package com.rayflow.server.model.request.job;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
@io.swagger.v3.oas.annotations.media.Schema(name = "JobGroupMoveRequest")
public class JobGroupMoveRequest {
    @NotBlank(message = "原目录不能为空")
    @Size(max = 128, message = "原目录不能超过 128 字符")
    private String sourceGroup;

    @Size(max = 128, message = "目标目录不能超过 128 字符")
    private String targetGroup;
}
