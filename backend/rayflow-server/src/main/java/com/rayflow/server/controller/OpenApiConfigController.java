package com.rayflow.server.controller;

import com.rayflow.server.security.RequireWorkspacePermission;

import com.rayflow.common.result.R;
import com.rayflow.server.model.request.system.OpenApiKeyRequest;
import com.rayflow.server.model.response.system.OpenApiConfigResponse;
import com.rayflow.server.model.response.system.OpenApiKeyCreatedResponse;
import com.rayflow.server.security.RequireLicenseFeature;
import com.rayflow.server.service.OpenApiService;
import io.swagger.v3.oas.annotations.Operation;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/open-api/config")
@RequireLicenseFeature("open_api")
@RequiredArgsConstructor
@RequireWorkspacePermission("open-api")
public class OpenApiConfigController {

    private final OpenApiService service;

    @Operation(summary = "获取当前工作空间开放 API 配置", operationId = "getOpenApiConfig")
    @GetMapping
    @RequireWorkspacePermission("open-api:read")
    public R<OpenApiConfigResponse> get(jakarta.servlet.http.HttpServletResponse response) {
        response.setHeader("Cache-Control", "no-store");
        return R.ok(service.current());
    }

    @Operation(summary = "启用或关闭当前工作空间开放 API", operationId = "setOpenApiEnabled")
    @PutMapping("/enabled")
    @RequireWorkspacePermission("open-api:manage")
    public R<OpenApiConfigResponse> enable(@RequestParam boolean enabled) {
        return R.ok(service.setEnabled(enabled));
    }

    @Operation(summary = "创建当前工作空间开放 API 密钥", operationId = "createOpenApiKey")
    @PostMapping("/keys")
    @RequireWorkspacePermission("open-api:manage")
    public R<OpenApiKeyCreatedResponse> createKey(@Valid @RequestBody OpenApiKeyRequest request) {
        return R.ok(service.createKey(request));
    }

    @Operation(summary = "吊销当前工作空间开放 API 密钥", operationId = "revokeOpenApiKey")
    @DeleteMapping("/keys/{id}")
    @RequireWorkspacePermission("open-api:manage")
    public R<Void> revokeKey(@PathVariable Long id) {
        service.revokeKey(id);
        return R.ok();
    }
}
