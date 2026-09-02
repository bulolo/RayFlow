package com.rayflow.server.controller;

import com.rayflow.common.result.R;
import com.rayflow.server.config.SwaggerConfig;
import com.rayflow.server.model.response.flink.FlinkJobExportDocument;
import com.rayflow.server.service.OpenApiService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/open/v1/workspaces/{workspaceSlug}/flink/jobs")
@RequiredArgsConstructor
public class OpenFlinkJobController {
    private final OpenApiService service;

    @Operation(summary = "读取工作空间当前 Flink 作业定义", operationId = "openListFlinkJobs")
    @SecurityRequirement(name = SwaggerConfig.OPEN_API_KEY_SCHEME)
    @GetMapping
    public R<FlinkJobExportDocument> list(@PathVariable String workspaceSlug,
                                           @Parameter(hidden = true)
                                           @RequestHeader(name = "X-RayFlow-API-Key", required = false) String apiKey,
                                           @RequestParam(required = false) String jobType) {
        return R.ok(service.exportJobs(workspaceSlug, apiKey, jobType));
    }
}
