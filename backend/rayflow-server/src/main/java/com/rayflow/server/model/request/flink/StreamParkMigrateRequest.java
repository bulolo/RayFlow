package com.rayflow.server.model.request.flink;

import jakarta.validation.constraints.NotBlank;
import lombok.Data;

/**
 * StreamPark job migration request.
 */
@Data
public class StreamParkMigrateRequest {

    @NotBlank(message = "作业名称不能为空")
    private String jobName;

    private Long clusterId;
}
