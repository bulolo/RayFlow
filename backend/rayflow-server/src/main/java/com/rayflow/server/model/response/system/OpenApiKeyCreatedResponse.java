package com.rayflow.server.model.response.system;

import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@Builder
public class OpenApiKeyCreatedResponse {
    private Long id;
    private String keyName;
    private String keyPrefix;
    private String apiKey;
    private boolean allowJobOperations;
    private LocalDateTime createdAt;
}
