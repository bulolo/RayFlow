package com.rayflow.server.controller;

import com.rayflow.common.result.R;
import com.rayflow.server.config.SwaggerConfig;
import com.rayflow.server.service.dependency.FlinkDependencyCatalog;
import com.rayflow.server.service.dependency.FlinkDependencyService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;

@Tag(name = "Flink Dependency Management")
@RestController
@RequestMapping("/api/platform/flink/dependencies")
@RequiredArgsConstructor
public class FlinkDependencyController {
    private static final String PROFILE_CONFLICT = "版本线已存在、已变更或有依赖任务执行中";
    private final FlinkDependencyService service;
    private final FlinkDependencyCatalog catalog;

    @GetMapping
    @Operation(summary = "查看依赖清单、准备状态及最近任务", operationId = "getFlinkDependencies")
    public R<FlinkDependencyService.Overview> overview(@RequestParam(required = false) String profileId) {
        return R.ok(service.overview(profileId == null ? catalog.profiles().get(0).id() : profileId));
    }

    @PostMapping("/profiles")
    @Operation(summary = "新增 Flink 依赖版本线", operationId = "createFlinkDependencyProfile")
    @ApiResponse(responseCode = "200", description = "OK", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "409", description = PROFILE_CONFLICT, content = @Content(
            mediaType = MediaType.APPLICATION_JSON_VALUE, schema = @Schema(ref = SwaggerConfig.ERROR_SCHEMA_REF)))
    public R<FlinkDependencyCatalog.Profile> createProfile(@RequestBody FlinkDependencyCatalog.Profile profile) {
        return R.ok(service.saveProfile(profile, true));
    }

    @PutMapping("/profiles/{profileId}")
    @Operation(summary = "维护 Flink 依赖版本线和组件", operationId = "updateFlinkDependencyProfile")
    @ApiResponse(responseCode = "200", description = "OK", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "409", description = PROFILE_CONFLICT, content = @Content(
            mediaType = MediaType.APPLICATION_JSON_VALUE, schema = @Schema(ref = SwaggerConfig.ERROR_SCHEMA_REF)))
    public R<FlinkDependencyCatalog.Profile> updateProfile(@PathVariable String profileId, @RequestBody FlinkDependencyCatalog.Profile profile) {
        if (!profileId.equals(profile.id())) throw new com.rayflow.common.exception.BusinessException(400, "版本线标识不一致");
        return R.ok(service.saveProfile(profile, false));
    }

    @DeleteMapping("/profiles/{profileId}")
    @Operation(summary = "删除尚未使用的自定义 Flink 依赖版本线", operationId = "deleteFlinkDependencyProfile")
    @ApiResponse(responseCode = "200", description = "OK", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "409", description = PROFILE_CONFLICT, content = @Content(
            mediaType = MediaType.APPLICATION_JSON_VALUE, schema = @Schema(ref = SwaggerConfig.ERROR_SCHEMA_REF)))
    public R<Void> deleteProfile(@PathVariable String profileId) {
        service.deleteProfile(profileId);
        return R.ok();
    }

    @GetMapping("/tasks/{id}")
    @Operation(summary = "查看指定依赖或内置运行时重启任务", operationId = "getFlinkDependencyTask")
    public R<FlinkDependencyService.FlinkDependencyTask> task(@PathVariable String id) {
        return R.ok(service.task(id));
    }

    @PostMapping("/tasks")
    @Operation(summary = "创建依赖准备、检查、重下、清理、发布或内置运行时重启任务", operationId = "startFlinkDependencyTask")
    @ApiResponse(responseCode = "200", description = "OK", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "409", description = "版本线已变更或有依赖任务执行中", content = @Content(
            mediaType = MediaType.APPLICATION_JSON_VALUE, schema = @Schema(ref = SwaggerConfig.ERROR_SCHEMA_REF)))
    public R<FlinkDependencyService.FlinkDependencyTask> start(@RequestBody FlinkDependencyService.Request request) {
        return R.ok(service.start(request));
    }
}
