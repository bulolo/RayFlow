package com.rayflow.server.controller;

import com.rayflow.common.result.R;
import com.rayflow.server.model.request.system.PlatformSettingsRequest;
import com.rayflow.server.model.response.system.PlatformSettingsResponse;
import com.rayflow.server.service.PlatformSettingsService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import com.rayflow.server.security.RequirePlatformAdmin;

@Tag(name = "Platform Settings")
@RestController
@RequestMapping("/api/platform/settings")
@RequiredArgsConstructor
public class PlatformSettingsController {

    private final PlatformSettingsService platformSettingsService;

    @Operation(summary = "获取平台全局配置", operationId = "getPlatformSettings")
    @GetMapping
    public R<PlatformSettingsResponse> getSettings() {
        return R.ok(PlatformSettingsResponse.from(platformSettingsService.getSettings()));
    }

    @Operation(summary = "更新平台全局配置", operationId = "updatePlatformSettings")
    @PutMapping
    @RequirePlatformAdmin
    public R<PlatformSettingsResponse> updateSettings(@Valid @RequestBody PlatformSettingsRequest request) {
        return R.ok(PlatformSettingsResponse.from(platformSettingsService.updateSettings(request)));
    }
}
