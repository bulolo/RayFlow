package com.rayflow.server.controller;

import com.rayflow.common.result.R;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/**
 * 健康检查
 */
@Tag(name = "System")
@RestController
public class HealthController {

    @Value("${rayflow.version:0.0.1}")
    private String version;

    @Operation(summary = "健康检查", operationId = "getHealth")
    @GetMapping("/api/health")
    public R<Map<String, String>> health() {
        return R.ok(Map.of(
            "status", "UP",
            "app", "RayFlow",
            "version", version
        ));
    }
}
