package com.rayflow.server.model.request.flink;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

/**
 * Flink cluster create/update request.
 */
@Data
public class FlinkClusterRequest {

    @NotBlank(message = "集群名称不能为空")
    @Size(max = 128, message = "集群名称不能超过 128 字符")
    private String clusterName;

    @NotBlank(message = "集群类型不能为空")
    @Pattern(regexp = "standalone|yarn|k8s", message = "集群类型不合法")
    private String clusterType;

    @NotBlank(message = "JobManager 地址不能为空")
    @Size(max = 256, message = "JobManager 地址不能超过 256 字符")
    @Pattern(regexp = "https?://[^\\s]+", message = "JobManager 地址必须是 http(s) URL")
    private String address;

    @Size(max = 256, message = "SQL Gateway 地址不能超过 256 字符")
    @Pattern(regexp = "https?://[^\\s]+", message = "SQL Gateway 地址必须是 http(s) URL")
    private String gatewayAddress;

    @Pattern(regexp = "RUNNING|STOPPED|UNREACHABLE", message = "集群状态不合法")
    private String status;

    @Size(max = 32, message = "Flink 版本不能超过 32 字符")
    private String flinkVersion;

    private String description;
}
