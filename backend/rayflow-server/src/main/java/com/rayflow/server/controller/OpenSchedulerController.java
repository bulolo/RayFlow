package com.rayflow.server.controller;

import com.rayflow.common.result.R;
import com.rayflow.server.config.SwaggerConfig;
import com.rayflow.server.model.response.scheduler.SchedulerExecutionResponse;
import com.rayflow.server.security.RequireLicenseFeature;
import com.rayflow.server.service.EditionService;
import com.rayflow.server.service.OpenApiService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/open/v1/scheduler")
@RequireLicenseFeature("open_api")
@RequiredArgsConstructor
public class OpenSchedulerController {

    private final OpenApiService service;
    private final EditionService editionService;

    @Operation(summary = "启动工作空间中的调度任务", operationId = "openStartSchedulerWorkflow")
    @SecurityRequirement(name = SwaggerConfig.OPEN_API_KEY_SCHEME)
    @PostMapping("/workflows/{workflowId}:start")
    public R<SchedulerExecutionResponse> start(
            @PathVariable Long workflowId,
            @Parameter(hidden = true)
            @RequestHeader(name = "X-RayFlow-API-Key", required = false) String apiKey) {
        requireSchedulerFeature();
        return R.ok(service.startSchedulerWorkflow(apiKey, workflowId));
    }

    @Operation(summary = "取消工作空间中的调度运行实例", operationId = "openCancelSchedulerExecution")
    @SecurityRequirement(name = SwaggerConfig.OPEN_API_KEY_SCHEME)
    @PostMapping("/executions/{executionId}:cancel")
    public R<SchedulerExecutionResponse> cancel(
            @PathVariable Long executionId,
            @Parameter(hidden = true)
            @RequestHeader(name = "X-RayFlow-API-Key", required = false) String apiKey) {
        requireSchedulerFeature();
        return R.ok(service.cancelSchedulerExecution(apiKey, executionId));
    }

    @Operation(summary = "查询工作空间中的调度运行状态", operationId = "openGetSchedulerExecutionStatus")
    @SecurityRequirement(name = SwaggerConfig.OPEN_API_KEY_SCHEME)
    @GetMapping("/executions/{executionId}/status")
    public R<SchedulerExecutionResponse> status(
            @PathVariable Long executionId,
            @Parameter(hidden = true)
            @RequestHeader(name = "X-RayFlow-API-Key", required = false) String apiKey) {
        requireSchedulerFeature();
        return R.ok(service.getSchedulerExecutionStatus(apiKey, executionId));
    }

    private void requireSchedulerFeature() {
        editionService.requireFeature("advanced_scheduler");
    }
}
