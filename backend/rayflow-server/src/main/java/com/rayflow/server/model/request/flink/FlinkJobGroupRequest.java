package com.rayflow.server.model.request.flink;

import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
@io.swagger.v3.oas.annotations.media.Schema(name = "JobGroupRequest")
public class FlinkJobGroupRequest {
    @Size(max = 128, message = "作业目录不能超过 128 字符")
    private String jobGroup;
}
