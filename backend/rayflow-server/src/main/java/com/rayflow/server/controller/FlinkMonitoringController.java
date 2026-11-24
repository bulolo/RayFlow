package com.rayflow.server.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.rayflow.common.result.R;
import com.rayflow.server.model.request.resource.FlinkMonitoringConfigRequest;
import com.rayflow.server.model.response.resource.FlinkMonitoringConfigResponse;
import com.rayflow.server.security.RequireWorkspacePermission;
import com.rayflow.server.service.FlinkMonitoringService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/flink-monitoring")
@RequiredArgsConstructor
@RequireWorkspacePermission("plugin")
public class FlinkMonitoringController {
    private final FlinkMonitoringService service;

    @GetMapping("/config")
    @RequireWorkspacePermission("plugin:read")
    public R<FlinkMonitoringConfigResponse> getConfig() { return R.ok(service.getConfig()); }

    @PutMapping("/config")
    @RequireWorkspacePermission("plugin:manage")
    public R<FlinkMonitoringConfigResponse> saveConfig(@Valid @RequestBody FlinkMonitoringConfigRequest request) {
        return R.ok(service.save(request));
    }

    @PostMapping("/test")
    @RequireWorkspacePermission("plugin:manage")
    public R<Boolean> test(@Valid @RequestBody FlinkMonitoringConfigRequest request) { return R.ok(service.test(request)); }

    @GetMapping("/query")
    @RequireWorkspacePermission("plugin:read")
    public R<JsonNode> query(@RequestParam String metric,
                             @RequestParam(required = false) String namespace,
                             @RequestParam(required = false) String app,
                             @RequestParam(required = false) String jobName,
                             @RequestParam(defaultValue = "1") int hours) {
        return R.ok(service.query(metric, namespace, app, jobName, hours));
    }

    @GetMapping("/labels")
    @RequireWorkspacePermission("plugin:read")
    public R<JsonNode> labels(@RequestParam String name,
                              @RequestParam(required = false) String namespace,
                              @RequestParam(required = false) String app) {
        return R.ok(service.labelValues(name, namespace, app));
    }
}
