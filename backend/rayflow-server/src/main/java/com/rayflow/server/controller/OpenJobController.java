package com.rayflow.server.controller;

import com.rayflow.common.result.R;
import com.rayflow.server.config.SwaggerConfig;
import com.rayflow.server.model.response.job.JobResponse;
import com.rayflow.server.model.response.job.JobExportDocument;
import com.rayflow.server.service.OpenApiService;
import com.rayflow.server.security.RequireLicenseFeature;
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
@RequireLicenseFeature("open_api")
@RequiredArgsConstructor
public class OpenJobController {
    private final OpenApiService service;

    @Operation(summary = "读取访问密钥所属工作空间的作业定义", operationId = "openListJobs")
    @SecurityRequirement(name = SwaggerConfig.OPEN_API_KEY_SCHEME)
    @GetMapping("/jobs")
    public R<JobExportDocument> list(@Parameter(hidden = true)
                                           @RequestHeader(name = "X-RayFlow-API-Key", required = false) String apiKey,
                                           @RequestParam(required = false) String jobType) {
        return R.ok(service.exportJobs(apiKey, jobType));
    }

    @Operation(summary = "启动工作空间中的作业", operationId = "openStartJob")
    @SecurityRequirement(name = SwaggerConfig.OPEN_API_KEY_SCHEME)
    @PostMapping("/jobs/{jobId}:start")
    public R<JobResponse> start(@PathVariable Long jobId,
                                     @Parameter(hidden = true)
                                     @RequestHeader(name = "X-RayFlow-API-Key", required = false) String apiKey) {
        return R.ok(service.startJob(apiKey, jobId));
    }

    @Operation(summary = "取消工作空间中的作业", operationId = "openCancelJob")
    @SecurityRequirement(name = SwaggerConfig.OPEN_API_KEY_SCHEME)
    @PostMapping("/jobs/{jobId}:cancel")
    public R<Void> cancel(@PathVariable Long jobId,
                          @Parameter(hidden = true)
                          @RequestHeader(name = "X-RayFlow-API-Key", required = false) String apiKey) {
        service.cancelJob(apiKey, jobId);
        return R.ok();
    }

    @Operation(summary = "查询工作空间中的作业状态", operationId = "openGetJobStatus")
    @SecurityRequirement(name = SwaggerConfig.OPEN_API_KEY_SCHEME)
    @GetMapping("/jobs/{jobId}:status")
    public R<JobResponse> status(@PathVariable Long jobId,
                                 @Parameter(hidden = true)
                                 @RequestHeader(name = "X-RayFlow-API-Key", required = false) String apiKey) {
        return R.ok(service.getJobStatus(apiKey, jobId));
    }
}
