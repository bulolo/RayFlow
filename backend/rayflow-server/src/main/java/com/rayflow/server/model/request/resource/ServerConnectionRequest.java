package com.rayflow.server.model.request.resource;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
public class ServerConnectionRequest {
    @NotBlank(message = "连接名称不能为空")
    @Size(max = 128, message = "连接名称不能超过 128 字符")
    private String connectionName;
    @NotBlank(message = "服务器地址不能为空")
    @Size(max = 255, message = "服务器地址不能超过 255 字符")
    private String host;
    @Min(value = 1, message = "端口必须大于 0")
    @Max(value = 65535, message = "端口不能超过 65535")
    private Integer port = 22;
    @NotBlank(message = "登录用户不能为空")
    @Size(max = 128, message = "登录用户不能超过 128 字符")
    private String username;
    @NotBlank(message = "认证方式不能为空")
    @Pattern(regexp = "PASSWORD|PRIVATE_KEY", message = "认证方式不合法")
    private String authType = "PASSWORD";
    private String password;
    private String privateKey;
    private String passphrase;
    private String knownHosts;
    @Size(max = 512, message = "描述不能超过 512 字符")
    private String description;
}
