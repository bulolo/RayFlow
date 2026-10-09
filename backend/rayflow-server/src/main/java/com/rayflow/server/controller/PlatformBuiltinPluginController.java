package com.rayflow.server.controller;

import com.rayflow.server.security.RequireWorkspacePermission;

import com.rayflow.common.result.R;
import com.rayflow.server.model.response.system.PlatformBuiltinPluginResponse;
import com.rayflow.server.service.BuiltinPluginService;
import io.swagger.v3.oas.annotations.Operation;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/platform/plugins")
@RequiredArgsConstructor
@RequireWorkspacePermission("plugin")
public class PlatformBuiltinPluginController {
    private final BuiltinPluginService service;

    @Operation(summary = "查询平台内置插件目录", operationId = "listPlatformBuiltinPlugins")
    @GetMapping
    public R<List<PlatformBuiltinPluginResponse>> list() {
        return R.ok(service.listPlatformCatalog());
    }
}
