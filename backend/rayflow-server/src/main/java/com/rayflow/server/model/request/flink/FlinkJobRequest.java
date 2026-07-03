package com.rayflow.server.model.request.flink;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

/**
 * Flink job create/update request.
 */
@Data
public class FlinkJobRequest {

    @NotBlank(message = "作业名称不能为空")
    @Size(max = 256, message = "作业名称不能超过 256 字符")
    private String jobName;

    @Size(max = 128, message = "作业目录不能超过 128 字符")
    private String jobGroup;

    @Pattern(regexp = "JAR|SQL", message = "作业类型不合法")
    private String jobType = "JAR";

    @Pattern(regexp = "REST|SQL_GATEWAY", message = "提交方式不合法")
    private String submitType = "REST";

    @Pattern(regexp = "standalone|yarn-session|yarn-per-job|k8s-session|k8s-application", message = "执行模式不合法")
    private String executionMode = "standalone";

    private Long clusterId;

    private String content;

    private String mainClass;

    private String args;

    private String flinkConfig;

    @Min(value = 1, message = "并行度不能小于 1")
    @Max(value = 1024, message = "并行度不能超过 1024")
    private Integer parallelism = 1;

    private String description;

    private String savepointPath;
}
