package com.rayflow.server.controller;

import com.rayflow.common.result.R;
import com.rayflow.server.config.SwaggerConfig;
import com.rayflow.server.model.response.flink.FlinkJobResponse;
import com.rayflow.server.model.response.flink.FlinkJobExportDocument;
import com.rayflow.server.model.response.system.OpenApiWorkspaceResponse;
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
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/open/v1")
@RequiredArgsConstructor
public class OpenFlinkJobController {
    private final OpenApiService service;

    @Operation(summary = "读取访问密钥所属工作空间", operationId = "openGetWorkspace")
    @SecurityRequirement(name = SwaggerConfig.OPEN_API_KEY_SCHEME)
    @GetMapping("/workspace")
    public R<OpenApiWorkspaceResponse> workspace(@Parameter(hidden = true)
                                                  @RequestHeader(name = "X-RayFlow-API-Key", required = false) String apiKey) {
        return R.ok(service.workspace(apiKey));
    }

    @Operation(summary = "读取访问密钥所属工作空间的 Flink 作业定义", operationId = "openListFlinkJobs")
    @SecurityRequirement(name = SwaggerConfig.OPEN_API_KEY_SCHEME)
    @GetMapping("/flink/jobs")
    public R<FlinkJobExportDocument> list(@Parameter(hidden = true)
                                           @RequestHeader(name = "X-RayFlow-API-Key", required = false) String apiKey,
                                           @RequestParam(required = false) String jobType) {
        return R.ok(service.exportJobs(apiKey, jobType));
    }

    @Operation(summary = "启动工作空间中的 Flink 作业", operationId = "openStartFlinkJob")
    @SecurityRequirement(name = SwaggerConfig.OPEN_API_KEY_SCHEME)
    @PostMapping("/flink/jobs/{jobId}:start")
    public R<FlinkJobResponse> start(@PathVariable Long jobId,
                                     @Parameter(hidden = true)
                                     @RequestHeader(name = "X-RayFlow-API-Key", required = false) String apiKey) {
        return R.ok(service.startJob(apiKey, jobId));
    }

    @Operation(summary = "取消工作空间中的 Flink 作业", operationId = "openCancelFlinkJob")
    @SecurityRequirement(name = SwaggerConfig.OPEN_API_KEY_SCHEME)
    @PostMapping("/flink/jobs/{jobId}:cancel")
    public R<Void> cancel(@PathVariable Long jobId,
                          @Parameter(hidden = true)
                          @RequestHeader(name = "X-RayFlow-API-Key", required = false) String apiKey) {
        service.cancelJob(apiKey, jobId);
        return R.ok();
    }
}
