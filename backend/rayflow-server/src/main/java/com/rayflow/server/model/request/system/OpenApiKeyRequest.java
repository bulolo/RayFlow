package com.rayflow.server.model.request.system;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
public class OpenApiKeyRequest {
    @NotBlank(message = "密钥名称不能为空")
    @Size(max = 64, message = "密钥名称不能超过 64 个字符")
    private String keyName;

    private Boolean allowJobOperations = false;
}
