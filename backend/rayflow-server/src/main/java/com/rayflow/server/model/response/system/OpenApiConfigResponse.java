package com.rayflow.server.model.response.system;

import lombok.Builder;
import lombok.Data;

@Data
@Builder
public class OpenApiConfigResponse {
    private boolean enabled;
    private String workspaceName;
    private String workspaceSlug;
    private String keyPrefix;
    private String apiKey;
}
