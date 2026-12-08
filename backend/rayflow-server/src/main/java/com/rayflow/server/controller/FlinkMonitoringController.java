package com.rayflow.server.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.rayflow.common.result.R;
import com.rayflow.server.model.request.resource.FlinkMonitoringConfigRequest;
import com.rayflow.server.model.response.resource.FlinkMonitoringConfigResponse;
import com.rayflow.server.security.RequireWorkspacePermission;
import com.rayflow.server.service.FlinkMonitoringService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import io.swagger.v3.oas.annotations.Operation;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/flink-monitoring")
@RequiredArgsConstructor
@RequireWorkspacePermission("plugin")
public class FlinkMonitoringController {
    private final FlinkMonitoringService service;

    @GetMapping("/config")
    @Operation(operationId = "getFlinkMonitoringConfig", summary = "获取 Flink 监控配置")
    @RequireWorkspacePermission("plugin:read")
    public R<FlinkMonitoringConfigResponse> getConfig() { return R.ok(service.getConfig()); }

    @PutMapping("/config")
    @Operation(operationId = "saveFlinkMonitoringConfig", summary = "保存 Flink 监控配置")
    @RequireWorkspacePermission("plugin:manage")
    public R<FlinkMonitoringConfigResponse> saveConfig(@Valid @RequestBody FlinkMonitoringConfigRequest request) {
        return R.ok(service.save(request));
    }

    @PostMapping("/config:test")
    @Operation(operationId = "testFlinkMonitoringConfig", summary = "测试 Prometheus 连接")
    @RequireWorkspacePermission("plugin:manage")
    public R<Boolean> test(@Valid @RequestBody FlinkMonitoringConfigRequest request) { return R.ok(service.test(request)); }

    @GetMapping("/query")
    @Operation(operationId = "queryFlinkMonitoringMetric", summary = "查询 Flink 监控指标")
    @RequireWorkspacePermission("plugin:read")
    public R<JsonNode> query(@RequestParam String metric,
                             @RequestParam(required = false) String namespace,
                             @RequestParam(required = false) String app,
                             @RequestParam(required = false) String flinkJobId,
                             @RequestParam(defaultValue = "1") int hours,
                             @RequestParam(required = false) Long end) {
        return R.ok(service.query(metric, namespace, app, flinkJobId, hours, end));
    }

    @GetMapping("/labels")
    @Operation(operationId = "listFlinkMonitoringLabels", summary = "查询 Flink 监控标签值")
    @RequireWorkspacePermission("plugin:read")
    public R<List<String>> labels(@RequestParam String name,
                                  @RequestParam(required = false) String namespace,
                                  @RequestParam(required = false) String flinkJobId) {
        return R.ok(service.labelValues(name, namespace, flinkJobId));
    }
}
