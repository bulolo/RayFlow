package com.rayflow.server.controller;

import com.rayflow.common.result.R;
import com.rayflow.server.service.dependency.FlinkDependencyCatalog;
import com.rayflow.server.service.dependency.FlinkDependencyService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

@Tag(name = "Flink Dependency Management")
@RestController
@RequestMapping("/api/platform/flink/dependencies")
@RequiredArgsConstructor
public class FlinkDependencyController {
    private final FlinkDependencyService service;
    private final FlinkDependencyCatalog catalog;

    @GetMapping
    @Operation(summary = "查看依赖清单、准备状态及最近任务", operationId = "getFlinkDependencies")
    public R<FlinkDependencyService.Overview> overview(@RequestParam(required = false) String profileId) {
        return R.ok(service.overview(profileId == null ? catalog.profiles().get(0).id() : profileId));
    }

    @PostMapping("/tasks")
    @Operation(summary = "创建依赖准备、检查、重下、清理、发布或内置运行时重启任务", operationId = "startFlinkDependencyTask")
    public R<FlinkDependencyService.Task> start(@RequestBody FlinkDependencyService.Request request) {
        return R.ok(service.start(request));
    }
}
