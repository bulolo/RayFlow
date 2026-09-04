package com.rayflow.server.model.response.system;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class OpenApiWorkspaceResponse {
    private String workspaceName;
    private String workspaceSlug;
}
