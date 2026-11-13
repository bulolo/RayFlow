package com.rayflow.server.model.response.system;

import com.rayflow.server.model.entity.OpenApiKey;
import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@Builder
public class OpenApiKeyResponse {
    private Long id;
    private String keyName;
    private String keyPrefix;
    @io.swagger.v3.oas.annotations.media.Schema(description = "完整密钥，仅有管理权限且已加密保存的密钥返回")
    private String apiKey;
    private LocalDateTime createdAt;

    public static OpenApiKeyResponse from(OpenApiKey key) {
        return OpenApiKeyResponse.builder()
                .id(key.getId())
                .keyName(key.getKeyName())
                .keyPrefix(key.getKeyPrefix())
                .createdAt(key.getCreatedAt())
                .build();
    }
}
