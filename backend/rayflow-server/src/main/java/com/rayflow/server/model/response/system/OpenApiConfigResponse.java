package com.rayflow.server.model.response.system;

import lombok.Builder;
import lombok.Data;

import java.util.List;

@Data
@Builder
public class OpenApiConfigResponse {
    private boolean enabled;
    private String workspaceName;
    private String workspaceSlug;
    private List<OpenApiKeyResponse> keys;
}
