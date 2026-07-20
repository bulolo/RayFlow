package com.rayflow.server.model.request.resource;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
public class DebeziumCdcJobRequest {

    @NotBlank(message = "CDC 作业名称不能为空")
    @Size(max = 128, message = "CDC 作业名称不能超过 128 字符")
    private String jobName;

    @NotBlank(message = "连接器类型不能为空")
    @Size(max = 256, message = "连接器类型不能超过 256 字符")
    private String connectorClass;

    @NotBlank(message = "CDC 作业配置不能为空")
    private String config;

    @Pattern(regexp = "ACTIVE|INACTIVE", message = "CDC 作业状态不合法")
    private String status = "ACTIVE";

    private String description;
}
