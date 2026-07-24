package com.rayflow.server.model.request.resource;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
public class DebeziumConnectorRequest {

    @NotBlank(message = "Debezium 连接器名称不能为空")
    @Size(max = 128, message = "Debezium 连接器名称不能超过 128 字符")
    private String connectorName;

    @NotBlank(message = "Kafka Connect 地址不能为空")
    @Size(max = 512, message = "Kafka Connect 地址不能超过 512 字符")
    private String connectUrl;

    @Size(max = 255, message = "Offset Storage Topic 不能超过 255 字符")
    private String offsetStorageTopic;

    @Pattern(regexp = "ACTIVE|INACTIVE|UNREACHABLE", message = "Debezium 连接器状态不合法")
    private String status = "ACTIVE";

    private String description;
}
