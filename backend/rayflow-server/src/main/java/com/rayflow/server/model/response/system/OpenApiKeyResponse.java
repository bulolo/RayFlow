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
    private boolean allowJobOperations;
    private LocalDateTime createdAt;

    public static OpenApiKeyResponse from(OpenApiKey key) {
        return OpenApiKeyResponse.builder()
                .id(key.getId())
                .keyName(key.getKeyName())
                .keyPrefix(key.getKeyPrefix())
                .allowJobOperations(Boolean.TRUE.equals(key.getAllowJobOperations()))
                .createdAt(key.getCreatedAt())
                .build();
    }
}
