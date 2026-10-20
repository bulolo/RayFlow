package com.rayflow.server.model.request.job;

import jakarta.validation.constraints.Size;
import jakarta.validation.constraints.Pattern;
import lombok.Data;

@Data
@io.swagger.v3.oas.annotations.media.Schema(name = "JobCopyRequest")
public class JobCopyRequest {

    @Size(max = 256, message = "作业名称不能超过 256 字符")
    @Pattern(regexp = "^[^_]*$", message = "作业名称不能包含下划线 _，请改用短横线，例如 my-text-transform")
    private String jobName;

    @Size(max = 128, message = "作业目录不能超过 128 字符")
    private String jobGroup;

    @Size(max = 512, message = "作业标签不能超过 512 字符")
    private String jobTags;
}
