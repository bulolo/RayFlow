package com.rayflow.server.controller;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.rayflow.common.result.R;
import com.rayflow.server.converter.JobConverter;
import com.rayflow.server.model.request.job.JobRequest;
import com.rayflow.server.model.request.CancelReasonRequest;
import com.rayflow.server.model.request.job.JobCopyRequest;
import com.rayflow.server.model.request.job.JobExportRequest;
import com.rayflow.server.model.request.job.JobImportRequest;
import com.rayflow.server.model.request.job.JobGroupMoveRequest;
import com.rayflow.server.model.request.job.JobGroupPathRequest;
import com.rayflow.server.model.request.job.JobGroupRequest;
import com.rayflow.server.model.request.job.JobNameRequest;
import com.rayflow.server.model.request.job.JobVersionRequest;
import com.rayflow.server.security.RequireWorkspacePermission;
import com.rayflow.server.service.WorkspacePermissionService;
import com.rayflow.server.model.request.job.RecoverRuntimeRequest;
import com.rayflow.server.model.request.flink.SavepointRequest;
import com.rayflow.server.model.response.flink.FlinkCheckpointResponse;
import com.rayflow.server.model.response.job.JobExecutionResponse;
import com.rayflow.server.model.response.job.JobLineageResponse;
import com.rayflow.server.model.response.job.JobLineageRebuildResponse;
import com.rayflow.server.model.response.job.JobResponse;
import com.rayflow.server.model.response.job.JobSummaryResponse;
import com.rayflow.server.model.response.job.JobExportDocument;
import com.rayflow.server.model.response.job.JobImportResponse;
import com.rayflow.server.model.response.job.JobImportValidationResponse;
import com.rayflow.server.model.response.job.JobVersionResponse;
import com.rayflow.server.model.response.job.JobVersionDetailResponse;
import com.rayflow.server.model.response.flink.FlinkJobVersionImageBuildResponse;
import com.rayflow.server.model.response.flink.FlinkK8sDiagnosticsResponse;
import com.rayflow.server.model.response.flink.FlinkSavepointRecordResponse;
import com.rayflow.server.model.response.flink.FlinkSavepointResponse;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.vo.PageRequestParams;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.service.FlinkJobRecoveryService;
import com.rayflow.server.service.FlinkSavepointService;
import com.rayflow.server.service.JobService;
import com.rayflow.server.service.lineage.JobLineageService;
import com.rayflow.server.service.JobGroupService;
import com.rayflow.server.service.JobTransferService;
import com.rayflow.server.service.JobRuntimeService;
import com.rayflow.server.service.JobVersionService;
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
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

/**
 * 通用作业管理
 */
@Tag(name = "Job Management")
@RestController
@RequestMapping("/api")
@RequiredArgsConstructor
@RequireWorkspacePermission("job")
public class JobController {

    private final JobService jobService;
    private final JobLineageService jobLineageService;
    private final JobGroupService jobGroupService;
    private final JobTransferService jobTransferService;
    private final JobRuntimeService jobRuntimeService;
    private final FlinkJobRecoveryService flinkJobRecoveryService;
    private final JobVersionService jobVersionService;
    private final FlinkSavepointService flinkSavepointService;
    private final WorkspacePermissionService workspacePermissionService;

    @Operation(summary = "分页查询开发目录作业摘要", operationId = "listJobSummaries")
    @GetMapping("/jobs/summaries")
    public R<PageResponse<JobSummaryResponse>> listSummaries(
            @RequestParam(name = "page", defaultValue = "1") int page,
            @RequestParam(name = "size", defaultValue = "200") int size,
            @RequestParam(name = "keyword", required = false) String keyword) {
        PageRequestParams pagination = PageRequestParams.of(1, page, size);
        List<String> permittedJobTypes = workspacePermissionService.jobTypesWithPermission("read");
        if (permittedJobTypes.isEmpty()) {
            return R.ok(PageResponse.fromList(List.of()));
        }
        IPage<Job> result = jobService.pageJobSummaries(pagination.toPage(), keyword, permittedJobTypes);
        return R.ok(PageResponse.fromPage(result, JobSummaryResponse::from));
    }

    @Operation(summary = "更新作业目录", operationId = "updateJobGroup")
    @PutMapping("/jobs/{id}/group")
    public R<Void> updateJobGroup(@PathVariable Long id, @Valid @RequestBody JobGroupRequest request) {
        jobService.updateJobGroup(id, request.getJobGroup());
        return R.ok();
    }

    @Operation(summary = "重命名作业", operationId = "renameJob")
    @PutMapping("/jobs/{id}/name")
    public R<Void> renameJob(@PathVariable Long id, @Valid @RequestBody JobNameRequest request) {
        jobService.renameJob(id, request.getJobName());
        return R.ok();
    }

    @Operation(summary = "移动作业目录", operationId = "moveJobGroup")
    @PostMapping("/jobs/groups:move")
    @Transactional
    public R<Void> moveJobGroup(@Valid @RequestBody JobGroupMoveRequest request) {
        jobGroupService.moveGroup(request.getSourceGroup(), request.getTargetGroup());
        jobService.moveJobGroup(request.getSourceGroup(), request.getTargetGroup());
        return R.ok();
    }

    @Operation(summary = "查询工作空间作业目录", operationId = "listJobGroups")
    @GetMapping("/jobs/groups")
    public R<List<String>> listJobGroups() {
        return R.ok(jobGroupService.listCurrentTenantGroups());
    }

    @Operation(summary = "创建工作空间作业目录", operationId = "createJobGroup")
    @PostMapping("/jobs/groups")
    public R<Void> createJobGroup(@Valid @RequestBody JobGroupPathRequest request) {
        jobGroupService.createGroup(request.getJobGroup());
        return R.ok();
    }

    @Operation(summary = "删除工作空间作业目录", operationId = "deleteJobGroup")
    @DeleteMapping("/jobs/groups")
    public R<Void> deleteJobGroup(@Valid @RequestBody JobGroupPathRequest request) {
        jobGroupService.deleteGroup(request.getJobGroup());
        return R.ok();
    }

    @Operation(summary = "分页查询作业列表", operationId = "listJobs")
    @GetMapping("/jobs")
    public R<PageResponse<JobResponse>> list(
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
            @RequestParam(name = "targets", required = false) String targets,
            @RequestParam(name = "sort", defaultValue = "jobName") String sort,
            @RequestParam(name = "order", defaultValue = "asc") String order) {
        PageRequestParams pagination = PageRequestParams.of(isPager, page, size);
        List<String> permittedJobTypes = workspacePermissionService.jobTypesWithPermission("read");
        if (jobType != null && !jobType.isBlank()) {
            workspacePermissionService.requireJobPermission(jobType, "read");
        }
        if (permittedJobTypes.isEmpty()) {
            return R.ok(PageResponse.fromList(List.of()));
        }
        Page<Job> queryPage = pagination.isPaged() ? pagination.toPage() : new Page<>(1, -1, false);
        IPage<Job> result = jobService.pageJobs(
                queryPage, keyword, jobName, jobTags, status, k8sStatus, jobType, runtimeMode, sort, order,
                targets,
                permittedJobTypes);
        return R.ok(PageResponse.fromPage(result, JobResponse::from));
    }

    @Operation(summary = "获取作业详情", operationId = "getJob")
    @GetMapping("/jobs/{id}")
    public R<JobResponse> detail(@PathVariable Long id) {
        return R.ok(JobResponse.from(jobService.getDetail(id, workspacePermissionService.hasPermission("scheduler:read"))));
    }

    @Operation(summary = "查询当前工作空间已保存的 Flink 作业表级血缘", operationId = "listJobLineage")
    @GetMapping("/jobs/lineage")
    @RequireWorkspacePermission("flink-job:read")
    public R<List<JobLineageResponse>> lineage() {
        return R.ok(jobLineageService.listCurrentTenantGraph());
    }

    @Operation(summary = "重新生成当前工作空间已标记且受支持的 Flink SQL 和 Paimon CDC 作业血缘", operationId = "rebuildJobLineage")
    @PostMapping("/jobs/lineage:rebuild")
    @RequireWorkspacePermission("flink-job:update")
    public R<JobLineageRebuildResponse> rebuildLineage() {
        return R.ok(jobLineageService.rebuildCurrentTenantGraph());
    }

    @Operation(summary = "创建作业", operationId = "createJob")
    @PostMapping("/jobs")
    public R<JobResponse> submit(@org.springframework.validation.annotation.Validated(JobRequest.Create.class) @RequestBody JobRequest request) {
        workspacePermissionService.requireJobPermission(request.getJobType(), "create");
        return R.ok(JobResponse.from(jobService.createJob(JobConverter.toEntity(request))));
    }

    @Operation(summary = "复制作业", operationId = "copyJob")
    @PostMapping("/jobs/{id}:copy")
    public R<JobResponse> copy(
            @PathVariable Long id,
            @Valid @RequestBody(required = false) JobCopyRequest request) {
        return R.ok(JobResponse.from(jobTransferService.copy(id, request)));
    }

    @Operation(summary = "导出作业", operationId = "exportJobs")
    @PostMapping("/jobs:export")
    public R<JobExportDocument> exportJobs(@Valid @RequestBody JobExportRequest request) {
        request.getIds().stream()
                .map(jobService::getRequired)
                .forEach(job -> workspacePermissionService.requireJobPermission(job.getJobType(), "transfer"));
        return R.ok(jobTransferService.exportJobs(request.getIds()));
    }

    @Operation(summary = "校验导入作业", operationId = "validateJobImport")
    @PostMapping("/jobs:validate-import")
    public R<JobImportValidationResponse> validateImport(@Valid @RequestBody JobImportRequest request) {
        requireImportPermissions(request.getDocument());
        return R.ok(jobTransferService.validateImport(request.getDocument()));
    }

    @Operation(summary = "导入作业", operationId = "importJobs")
    @PostMapping("/jobs:import")
    public R<JobImportResponse> importJobs(@Valid @RequestBody JobImportRequest request) {
        requireImportPermissions(request.getDocument());
        return R.ok(jobTransferService.importJobs(request.getDocument()));
    }

    @Operation(summary = "启动作业", operationId = "startJob")
    @PostMapping("/jobs/{id}:start")
    public R<JobResponse> start(
            @PathVariable Long id,
            @RequestParam(name = "savepointPath", required = false) String savepointPath,
            @RequestParam(name = "paimonStartupOverrides", required = false) String paimonStartupOverrides,
            @RequestParam(name = "paimonStartupTimestampMillis", required = false) Long paimonStartupTimestampMillis) {
        String startupMode = paimonStartupTimestampMillis == null ? null : "from-timestamp";
        return R.ok(JobResponse.from(jobRuntimeService.startJob(id, savepointPath, startupMode, paimonStartupTimestampMillis, null, paimonStartupOverrides)));
    }

    @Operation(summary = "异步启动作业", description = "立即返回持久化 executionId；提交结果通过执行详情接口查询", operationId = "startJobAsync")
    @PostMapping("/jobs/{id}:start-async")
    public R<JobExecutionResponse> startAsync(
            @PathVariable Long id,
            @RequestParam(name = "savepointPath", required = false) String savepointPath,
            @RequestParam(name = "paimonStartupOverrides", required = false) String paimonStartupOverrides,
            @RequestParam(name = "paimonStartupTimestampMillis", required = false) Long paimonStartupTimestampMillis) {
        String startupMode = paimonStartupTimestampMillis == null ? null : "from-timestamp";
        return R.ok(JobExecutionResponse.from(jobRuntimeService.startJobAsync(id, savepointPath, startupMode, paimonStartupTimestampMillis, null, paimonStartupOverrides)));
    }

    @Operation(summary = "调试作业草稿", operationId = "debugJob")
    @PostMapping("/jobs/{id}:debug")
    public R<JobResponse> debug(@PathVariable Long id) {
        return R.ok(JobResponse.from(jobRuntimeService.debugJob(id)));
    }

    @Operation(summary = "发布作业版本", operationId = "publishJob")
    @PostMapping("/jobs/{id}:publish")
    public R<JobVersionResponse> publish(@PathVariable Long id, @RequestBody(required = false) JobVersionRequest request) {
        return R.ok(jobVersionService.publishVersion(id, request == null ? null : request.getRemark()));
    }

    @Operation(summary = "查询作业版本列表", operationId = "listJobVersions")
    @GetMapping("/jobs/{id}/versions")
    public R<List<JobVersionResponse>> listVersions(@PathVariable Long id) {
        return R.ok(jobVersionService.listVersions(id));
    }

    @Operation(summary = "查询作业版本详情", operationId = "getJobVersion")
    @GetMapping("/jobs/{id}/versions/{versionId}")
    public R<JobVersionDetailResponse> getVersion(@PathVariable Long id, @PathVariable Long versionId) {
        return R.ok(jobVersionService.getVersionDetail(id, versionId));
    }

    @Operation(summary = "查询作业版本镜像构建状态", operationId = "getJobVersionImageBuild")
    @GetMapping("/jobs/{id}/versions/{versionId}/image-build")
    public R<FlinkJobVersionImageBuildResponse> getVersionImageBuild(
            @PathVariable Long id,
            @PathVariable Long versionId) {
        return R.ok(jobVersionService.getVersionImageBuild(id, versionId));
    }

    @Operation(summary = "重试 K8s 作业版本镜像构建", operationId = "retryJobVersionImageBuild")
    @PostMapping("/jobs/{id}/versions/{versionId}:retry-image-build")
    public R<JobVersionResponse> retryVersionImageBuild(@PathVariable Long id, @PathVariable Long versionId) {
        return R.ok(jobVersionService.retryVersionImageBuild(id, versionId));
    }

    @Operation(summary = "启动指定作业版本", operationId = "startJobVersion")
    @PostMapping("/jobs/{id}/versions/{versionId}:start")
    public R<JobResponse> startVersion(
            @PathVariable Long id,
            @PathVariable Long versionId,
            @RequestParam(name = "savepointPath", required = false) String savepointPath) {
        return R.ok(JobResponse.from(jobRuntimeService.startJobVersion(id, versionId, savepointPath)));
    }

    @Operation(summary = "删除作业版本", operationId = "deleteJobVersion")
    @DeleteMapping("/jobs/{id}/versions/{versionId}")
    public R<Void> deleteVersion(@PathVariable Long id, @PathVariable Long versionId) {
        jobVersionService.deleteVersion(id, versionId);
        return R.ok();
    }

    @Operation(summary = "查询作业执行历史", operationId = "listJobExecutions")
    @GetMapping("/jobs/{id}/executions")
    public R<List<JobExecutionResponse>> listExecutions(@PathVariable Long id) {
        return R.ok(jobService.listExecutionResponses(id));
    }

    @Operation(summary = "查询作业执行详情", operationId = "getJobExecution")
    @GetMapping("/jobs/{id}/executions/{executionId}")
    public R<JobExecutionResponse> getExecution(@PathVariable Long id, @PathVariable Long executionId) {
        return R.ok(jobService.getExecutionResponse(id, executionId));
    }

    @Operation(summary = "查询 K8s Application 诊断信息", operationId = "getFlinkK8sDiagnostics")
    @GetMapping("/jobs/{id}/k8s-diagnostics")
    public R<FlinkK8sDiagnosticsResponse> getK8sDiagnostics(
            @PathVariable Long id,
            @RequestParam(name = "executionId", required = false) Long executionId) {
        return R.ok(jobService.getK8sDiagnostics(id, executionId));
    }

    @Operation(summary = "更新作业", operationId = "updateJob")
    @PutMapping("/jobs/{id}")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody JobRequest request) {
        workspacePermissionService.requireJobPermission(jobService.getRequired(id).getJobType(), "update");
        if (request.getJobType() != null) {
            workspacePermissionService.requireJobPermission(request.getJobType(), "update");
        }
        jobService.updateJob(id, JobConverter.toEntity(request));
        return R.ok();
    }

    @Operation(summary = "取消作业", operationId = "cancelJob")
    @PostMapping("/jobs/{id}:cancel")
    public R<Void> cancel(@PathVariable Long id, @Valid @RequestBody(required = false) CancelReasonRequest request) {
        jobRuntimeService.cancelJob(id, request == null ? null : request.getReason());
        return R.ok();
    }

    @Operation(summary = "强制取消作业本地运行状态", operationId = "forceCancelJob")
    @PostMapping("/jobs/{id}:force-cancel")
    public R<Void> forceCancel(@PathVariable Long id) {
        jobRuntimeService.forceCancelJob(id);
        return R.ok();
    }

    @Operation(summary = "恢复并重新关联 K8s 作业实例", description = "Application 自动发现 FlinkDeployment；Session 需提供 Flink Job ID", operationId = "recoverJobRuntime")
    @PostMapping("/jobs/{id}:recover-runtime")
    public R<JobResponse> recoverRuntime(@PathVariable Long id,
                                         @Valid @RequestBody(required = false) RecoverRuntimeRequest request) {
        return R.ok(JobResponse.from(flinkJobRecoveryService.recoverRuntimeJob(id,
                request == null ? null : request.getFlinkJobId())));
    }

    @Operation(summary = "触发 Savepoint", operationId = "triggerFlinkSavepoint")
    @PostMapping("/jobs/{id}:trigger-savepoint")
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

    @Operation(summary = "删除作业", operationId = "deleteJob")
    @DeleteMapping("/jobs/{id}")
    public R<Void> delete(@PathVariable Long id) {
        jobService.deleteJob(id);
        return R.ok();
    }

    private void requireImportPermissions(JobExportDocument document) {
        document.getJobs().forEach(job ->
                workspacePermissionService.requireJobPermission(job.getJobType(), "transfer"));
    }

}
