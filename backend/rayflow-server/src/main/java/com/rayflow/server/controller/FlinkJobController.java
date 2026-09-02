package com.rayflow.server.controller;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.rayflow.common.result.R;
import com.rayflow.server.converter.FlinkJobConverter;
import com.rayflow.server.model.request.flink.FlinkJobRequest;
import com.rayflow.server.model.request.flink.FlinkJobCopyRequest;
import com.rayflow.server.model.request.flink.FlinkJobExportRequest;
import com.rayflow.server.model.request.flink.FlinkJobImportRequest;
import com.rayflow.server.model.request.flink.FlinkJobGroupMoveRequest;
import com.rayflow.server.model.request.flink.FlinkJobGroupRequest;
import com.rayflow.server.model.request.flink.FlinkJobNameRequest;
import com.rayflow.server.model.request.flink.FlinkJobVersionRequest;
import com.rayflow.server.model.request.flink.SavepointRequest;
import com.rayflow.server.model.response.flink.FlinkCheckpointResponse;
import com.rayflow.server.model.response.flink.FlinkJobExecutionResponse;
import com.rayflow.server.model.response.flink.FlinkJobResponse;
import com.rayflow.server.model.response.flink.FlinkJobSummaryResponse;
import com.rayflow.server.model.response.flink.FlinkJobExportDocument;
import com.rayflow.server.model.response.flink.FlinkSqlDraftComparisonDocument;
import com.rayflow.server.model.response.flink.FlinkJobImportResponse;
import com.rayflow.server.model.response.flink.FlinkJobImportValidationResponse;
import com.rayflow.server.model.response.flink.FlinkJobVersionResponse;
import com.rayflow.server.model.response.flink.FlinkJobVersionDetailResponse;
import com.rayflow.server.model.response.flink.FlinkJobVersionImageBuildResponse;
import com.rayflow.server.model.response.flink.FlinkK8sDiagnosticsResponse;
import com.rayflow.server.model.response.flink.FlinkSavepointRecordResponse;
import com.rayflow.server.model.response.flink.FlinkSavepointResponse;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.vo.PageRequestParams;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.service.FlinkSavepointService;
import com.rayflow.server.service.FlinkJobService;
import com.rayflow.server.service.FlinkJobTransferService;
import com.rayflow.server.service.FlinkJobRuntimeService;
import com.rayflow.server.service.FlinkJobVersionService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * Flink 作业管理
 */
@Tag(name = "Flink Job Management")
@RestController
@RequestMapping("/api/flink")
@RequiredArgsConstructor
public class FlinkJobController {

    private final FlinkJobService flinkJobService;
    private final FlinkJobTransferService flinkJobTransferService;
    private final FlinkJobRuntimeService flinkJobRuntimeService;
    private final FlinkJobVersionService flinkJobVersionService;
    private final FlinkSavepointService flinkSavepointService;

    @Operation(summary = "分页查询开发目录作业摘要", operationId = "listFlinkJobSummaries")
    @GetMapping("/jobs/summaries")
    public R<PageResponse<FlinkJobSummaryResponse>> listSummaries(
            @RequestParam(name = "page", defaultValue = "1") int page,
            @RequestParam(name = "size", defaultValue = "200") int size,
            @RequestParam(name = "keyword", required = false) String keyword) {
        PageRequestParams pagination = PageRequestParams.of(1, page, size);
        IPage<FlinkJob> result = flinkJobService.pageJobSummaries(pagination.toPage(), keyword);
        return R.ok(PageResponse.fromPage(result, FlinkJobSummaryResponse::from));
    }

    @Operation(summary = "更新作业目录", operationId = "updateFlinkJobGroup")
    @PutMapping("/jobs/{id}/group")
    public R<Void> updateJobGroup(@PathVariable Long id, @Valid @RequestBody FlinkJobGroupRequest request) {
        flinkJobService.updateJobGroup(id, request.getJobGroup());
        return R.ok();
    }

    @Operation(summary = "重命名作业", operationId = "renameFlinkJob")
    @PutMapping("/jobs/{id}/name")
    public R<Void> renameJob(@PathVariable Long id, @Valid @RequestBody FlinkJobNameRequest request) {
        flinkJobService.renameJob(id, request.getJobName());
        return R.ok();
    }

    @Operation(summary = "移动作业目录", operationId = "moveFlinkJobGroup")
    @PutMapping("/jobs/groups:move")
    public R<Void> moveJobGroup(@Valid @RequestBody FlinkJobGroupMoveRequest request) {
        flinkJobService.moveJobGroup(request.getSourceGroup(), request.getTargetGroup());
        return R.ok();
    }

    @Operation(summary = "分页查询作业列表", operationId = "listFlinkJobs")
    @GetMapping("/jobs")
    public R<PageResponse<FlinkJobResponse>> list(
            @RequestParam(name = "isPager", defaultValue = "1") int isPager,
            @RequestParam(name = "page", defaultValue = "1") int page,
            @RequestParam(name = "size", defaultValue = "20") int size,
            @RequestParam(name = "keyword", required = false) String keyword,
            @RequestParam(name = "jobName", required = false) String jobName,
            @RequestParam(name = "jobTags", required = false) String jobTags,
            @RequestParam(name = "status", required = false) String status,
            @RequestParam(name = "k8sStatus", required = false) String k8sStatus,
            @RequestParam(name = "jobType", required = false) String jobType,
            @RequestParam(name = "runtimeMode", required = false) String runtimeMode,
            @RequestParam(name = "sort", defaultValue = "jobName") String sort,
            @RequestParam(name = "order", defaultValue = "asc") String order) {
        PageRequestParams pagination = PageRequestParams.of(1, page, size);
        IPage<FlinkJob> result = flinkJobService.pageJobs(
                pagination.toPage(), keyword, jobName, jobTags, status, k8sStatus, jobType, runtimeMode, sort, order);
        return R.ok(PageResponse.fromPage(result, FlinkJobResponse::from));
    }

    @Operation(summary = "获取作业详情", operationId = "getFlinkJob")
    @GetMapping("/jobs/{id}")
    public R<FlinkJobResponse> detail(@PathVariable Long id) {
        return R.ok(FlinkJobResponse.from(flinkJobService.getRequired(id)));
    }

    @Operation(summary = "创建作业", operationId = "createFlinkJob")
    @PostMapping("/jobs")
    public R<FlinkJobResponse> submit(@Valid @RequestBody FlinkJobRequest request) {
        return R.ok(FlinkJobResponse.from(flinkJobService.createJob(FlinkJobConverter.toEntity(request))));
    }

    @Operation(summary = "复制作业", operationId = "copyFlinkJob")
    @PostMapping("/jobs/{id}:copy")
    public R<FlinkJobResponse> copy(
            @PathVariable Long id,
            @Valid @RequestBody(required = false) FlinkJobCopyRequest request) {
        return R.ok(FlinkJobResponse.from(flinkJobTransferService.copy(id, request)));
    }

    @Operation(summary = "导出作业", operationId = "exportFlinkJobs")
    @PostMapping("/jobs:export")
    public R<FlinkJobExportDocument> exportJobs(@Valid @RequestBody FlinkJobExportRequest request) {
        return R.ok(flinkJobTransferService.exportJobs(request.getIds()));
    }

    @Operation(summary = "导出当前工作空间全部 SQL 草稿用于环境对比", operationId = "exportFlinkSqlDraftComparison")
    @GetMapping("/jobs:export-comparison")
    public R<FlinkSqlDraftComparisonDocument> exportSqlDraftComparison() {
        return R.ok(flinkJobTransferService.exportAllSqlDrafts());
    }

    @Operation(summary = "校验导入作业", operationId = "validateFlinkJobImport")
    @PostMapping("/jobs:import/validate")
    public R<FlinkJobImportValidationResponse> validateImport(@Valid @RequestBody FlinkJobImportRequest request) {
        return R.ok(flinkJobTransferService.validateImport(request.getDocument()));
    }

    @Operation(summary = "导入作业", operationId = "importFlinkJobs")
    @PostMapping("/jobs:import")
    public R<FlinkJobImportResponse> importJobs(@Valid @RequestBody FlinkJobImportRequest request) {
        return R.ok(flinkJobTransferService.importJobs(request.getDocument()));
    }

    @Operation(summary = "启动作业", operationId = "startFlinkJob")
    @PostMapping("/jobs/{id}:start")
    public R<FlinkJobResponse> start(
            @PathVariable Long id,
            @RequestParam(name = "savepointPath", required = false) String savepointPath) {
        return R.ok(FlinkJobResponse.from(flinkJobRuntimeService.startJob(id, savepointPath)));
    }

    @Operation(summary = "调试作业草稿", operationId = "debugFlinkJob")
    @PostMapping("/jobs/{id}:debug")
    public R<FlinkJobResponse> debug(@PathVariable Long id) {
        return R.ok(FlinkJobResponse.from(flinkJobRuntimeService.debugJob(id)));
    }

    @Operation(summary = "发布作业版本", operationId = "publishFlinkJob")
    @PostMapping("/jobs/{id}:publish")
    public R<FlinkJobVersionResponse> publish(@PathVariable Long id, @RequestBody(required = false) FlinkJobVersionRequest request) {
        return R.ok(flinkJobVersionService.publishVersion(id, request == null ? null : request.getRemark()));
    }

    @Operation(summary = "查询作业版本列表", operationId = "listFlinkJobVersions")
    @GetMapping("/jobs/{id}/versions")
    public R<List<FlinkJobVersionResponse>> listVersions(@PathVariable Long id) {
        return R.ok(flinkJobVersionService.listVersions(id));
    }

    @Operation(summary = "查询作业版本详情", operationId = "getFlinkJobVersion")
    @GetMapping("/jobs/{id}/versions/{versionId}")
    public R<FlinkJobVersionDetailResponse> getVersion(@PathVariable Long id, @PathVariable Long versionId) {
        return R.ok(flinkJobVersionService.getVersionDetail(id, versionId));
    }

    @Operation(summary = "查询作业版本镜像构建状态", operationId = "getFlinkJobVersionImageBuild")
    @GetMapping("/jobs/{id}/versions/{versionId}/image-build")
    public R<FlinkJobVersionImageBuildResponse> getVersionImageBuild(
            @PathVariable Long id,
            @PathVariable Long versionId) {
        return R.ok(flinkJobVersionService.getVersionImageBuild(id, versionId));
    }

    @Operation(summary = "重试 K8s 作业版本镜像构建", operationId = "retryFlinkJobVersionImageBuild")
    @PostMapping("/jobs/{id}/versions/{versionId}:retryImageBuild")
    public R<FlinkJobVersionResponse> retryVersionImageBuild(@PathVariable Long id, @PathVariable Long versionId) {
        return R.ok(flinkJobVersionService.retryVersionImageBuild(id, versionId));
    }

    @Operation(summary = "启动指定作业版本", operationId = "startFlinkJobVersion")
    @PostMapping("/jobs/{id}/versions/{versionId}:start")
    public R<FlinkJobResponse> startVersion(
            @PathVariable Long id,
            @PathVariable Long versionId,
            @RequestParam(name = "savepointPath", required = false) String savepointPath) {
        return R.ok(FlinkJobResponse.from(flinkJobRuntimeService.startJobVersion(id, versionId, savepointPath)));
    }

    @Operation(summary = "删除作业版本", operationId = "deleteFlinkJobVersion")
    @DeleteMapping("/jobs/{id}/versions/{versionId}")
    public R<Void> deleteVersion(@PathVariable Long id, @PathVariable Long versionId) {
        flinkJobVersionService.deleteVersion(id, versionId);
        return R.ok();
    }

    @Operation(summary = "查询作业执行历史", operationId = "listFlinkJobExecutions")
    @GetMapping("/jobs/{id}/executions")
    public R<List<FlinkJobExecutionResponse>> listExecutions(@PathVariable Long id) {
        return R.ok(flinkJobService.listExecutionResponses(id));
    }

    @Operation(summary = "查询作业执行详情", operationId = "getFlinkJobExecution")
    @GetMapping("/jobs/{id}/executions/{executionId}")
    public R<FlinkJobExecutionResponse> getExecution(@PathVariable Long id, @PathVariable Long executionId) {
        return R.ok(flinkJobService.getExecutionResponse(id, executionId));
    }

    @Operation(summary = "查询 K8s Application 诊断信息", operationId = "getFlinkK8sDiagnostics")
    @GetMapping("/jobs/{id}/k8s-diagnostics")
    public R<FlinkK8sDiagnosticsResponse> getK8sDiagnostics(
            @PathVariable Long id,
            @RequestParam(name = "executionId", required = false) Long executionId) {
        return R.ok(flinkJobService.getK8sDiagnostics(id, executionId));
    }

    @Operation(summary = "更新作业", operationId = "updateFlinkJob")
    @PutMapping("/jobs/{id}")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody FlinkJobRequest request) {
        flinkJobService.updateJob(id, FlinkJobConverter.toEntity(request));
        return R.ok();
    }

    @Operation(summary = "取消作业", operationId = "cancelFlinkJob")
    @PostMapping("/jobs/{id}:cancel")
    public R<Void> cancel(@PathVariable Long id) {
        flinkJobRuntimeService.cancelJob(id);
        return R.ok();
    }

    @Operation(summary = "强制取消作业本地运行状态", operationId = "forceCancelFlinkJob")
    @PostMapping("/jobs/{id}:forceCancel")
    public R<Void> forceCancel(@PathVariable Long id) {
        flinkJobRuntimeService.forceCancelJob(id);
        return R.ok();
    }

    @Operation(summary = "恢复并重新关联运行中的 K8s Application 作业实例", operationId = "recoverFlinkJobRuntime")
    @PostMapping("/jobs/{id}:recoverRuntime")
    public R<FlinkJobResponse> recoverRuntime(@PathVariable Long id) {
        return R.ok(FlinkJobResponse.from(flinkJobRuntimeService.recoverRuntimeJob(id)));
    }

    @Operation(summary = "触发 Savepoint", operationId = "triggerFlinkSavepoint")
    @PostMapping("/jobs/{id}:triggerSavepoint")
    public R<FlinkSavepointResponse> triggerSavepoint(
            @PathVariable Long id,
            @Valid @RequestBody(required = false) SavepointRequest request) {
        return R.ok(flinkSavepointService.trigger(
                id,
                request == null ? null : request.getTargetDirectory(),
                request != null && Boolean.TRUE.equals(request.getCancelJob())
        ));
    }

    @Operation(summary = "查询作业 Savepoint 列表", operationId = "listFlinkSavepoints")
    @GetMapping("/jobs/{id}/savepoints")
    public R<List<FlinkSavepointRecordResponse>> listSavepoints(@PathVariable Long id) {
        return R.ok(flinkSavepointService.listByJob(id));
    }

    @Operation(summary = "查询作业 Checkpoint 状态", operationId = "getFlinkCheckpoints")
    @GetMapping("/jobs/{id}/checkpoints")
    public R<FlinkCheckpointResponse> getCheckpoints(@PathVariable Long id) {
        return R.ok(flinkSavepointService.getCheckpoints(id));
    }

    @Operation(summary = "删除作业", operationId = "deleteFlinkJob")
    @DeleteMapping("/jobs/{id}")
    public R<Void> delete(@PathVariable Long id) {
        flinkJobService.deleteJob(id);
        return R.ok();
    }

}
