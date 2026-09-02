package com.rayflow.server.controller;
import com.rayflow.common.result.R;
import com.rayflow.server.model.response.system.OpenApiConfigResponse;
import com.rayflow.server.service.OpenApiService;
import io.swagger.v3.oas.annotations.Operation;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;
@RestController @RequestMapping("/api/open-api/config") @RequiredArgsConstructor
public class OpenApiConfigController {
    private final OpenApiService service;
    @Operation(summary = "获取当前工作空间开放 API 配置", operationId = "getOpenApiConfig")
    @GetMapping public R<OpenApiConfigResponse> get() { return R.ok(service.current()); }
    @Operation(summary = "启用或关闭当前工作空间开放 API", operationId = "setOpenApiEnabled")
    @PutMapping("/enabled") public R<OpenApiConfigResponse> enable(@RequestParam boolean enabled) { return R.ok(service.setEnabled(enabled)); }
    @Operation(summary = "生成或轮换当前工作空间开放 API 密钥", operationId = "rotateOpenApiKey")
    @PostMapping("/keys:rotate") public R<OpenApiConfigResponse> rotate() { return R.ok(service.rotateKey()); }
}
