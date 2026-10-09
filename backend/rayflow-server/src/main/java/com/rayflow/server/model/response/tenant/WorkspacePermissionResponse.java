package com.rayflow.server.model.response.tenant;

import java.util.List;

public record WorkspacePermissionResponse(
        boolean platformAdmin,
        boolean workspaceAdmin,
        List<String> permissionKeys) {
}
