package com.rayflow.server.controller;

import com.rayflow.common.result.R;
import com.rayflow.server.model.response.tenant.WorkspacePermissionResponse;
import com.rayflow.server.service.WorkspacePermissionService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/workspace/permissions")
@RequiredArgsConstructor
public class WorkspacePermissionController {

    private final WorkspacePermissionService permissionService;

    @GetMapping("/current")
    public R<WorkspacePermissionResponse> current() {
        return R.ok(permissionService.currentPermissions());
    }
}
