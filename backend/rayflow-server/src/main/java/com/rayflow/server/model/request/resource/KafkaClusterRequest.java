package com.rayflow.server.model.request.resource;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
public class KafkaClusterRequest {

    @NotBlank(message = "Kafka 集群名称不能为空")
    @Size(max = 128, message = "Kafka 集群名称不能超过 128 字符")
    private String clusterName;

    @NotBlank(message = "Bootstrap servers 不能为空")
    @Size(max = 512, message = "Bootstrap servers 不能超过 512 字符")
    private String bootstrapServers;

    @Pattern(regexp = "PLAINTEXT|SSL|SASL_PLAINTEXT|SASL_SSL", message = "Kafka 安全协议不合法")
    private String securityProtocol = "PLAINTEXT";

    @Size(max = 64, message = "SASL 机制不能超过 64 字符")
    private String saslMechanism;

    @Size(max = 128, message = "用户名不能超过 128 字符")
    private String username;

    @Size(max = 256, message = "密码不能超过 256 字符")
    private String password;

    @Pattern(regexp = "ACTIVE|INACTIVE", message = "Kafka 集群启用状态不合法")
    private String status = "ACTIVE";

    private String description;
}
