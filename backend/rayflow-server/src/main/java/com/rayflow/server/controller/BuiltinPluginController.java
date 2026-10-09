package com.rayflow.server.controller;

import com.rayflow.server.security.RequireWorkspacePermission;

import com.rayflow.common.result.R;
import com.rayflow.server.model.response.system.BuiltinPluginResponse;
import com.rayflow.server.service.BuiltinPluginService;
import io.swagger.v3.oas.annotations.Operation;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/plugins")
@RequiredArgsConstructor
@RequireWorkspacePermission("plugin")
public class BuiltinPluginController {
    private final BuiltinPluginService service;

    @Operation(summary = "查询当前工作空间可添加的内置插件", operationId = "listBuiltinPlugins")
    @GetMapping
    @RequireWorkspacePermission("plugin:read")
    public R<List<BuiltinPluginResponse>> list() {
        return R.ok(service.listWorkspaceCatalog());
    }

    @Operation(summary = "添加内置插件到当前工作空间", operationId = "installBuiltinPlugin")
    @PostMapping("/{pluginKey}:install")
    @RequireWorkspacePermission("plugin:manage")
    public R<BuiltinPluginResponse> install(@PathVariable String pluginKey) {
        return R.ok(service.install(pluginKey));
    }

    @Operation(summary = "从当前工作空间移除内置插件", operationId = "uninstallBuiltinPlugin")
    @DeleteMapping("/{pluginKey}")
    @RequireWorkspacePermission("plugin:manage")
    public R<Void> uninstall(@PathVariable String pluginKey) {
        service.uninstall(pluginKey);
        return R.ok();
    }
}
