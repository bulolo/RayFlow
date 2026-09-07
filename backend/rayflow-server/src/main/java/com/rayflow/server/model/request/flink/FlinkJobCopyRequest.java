package com.rayflow.server.model.request.flink;

import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
@io.swagger.v3.oas.annotations.media.Schema(name = "JobCopyRequest")
public class FlinkJobCopyRequest {

    @Size(max = 256, message = "作业名称不能超过 256 字符")
    private String jobName;

    @Size(max = 128, message = "作业目录不能超过 128 字符")
    private String jobGroup;
}
