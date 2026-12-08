package com.rayflow.server.controller;

import com.rayflow.server.security.RequireWorkspacePermission;

import com.rayflow.common.result.R;
import com.rayflow.server.model.request.scheduler.SchedulerWorkflowBundle;
import com.rayflow.server.model.request.scheduler.SchedulerWorkflowImportRequest;
import com.rayflow.server.model.response.scheduler.SchedulerWorkflowImportPreview;
import com.rayflow.server.service.SchedulerWorkflowTransferService;
import com.rayflow.server.model.request.scheduler.SchedulerDefinitionRequest;
import com.rayflow.server.model.request.scheduler.SchedulerRunRequest;
import com.rayflow.server.model.request.scheduler.SchedulerVersionRequest;
import com.rayflow.server.model.request.scheduler.SchedulerWorkflowRequest;
import com.rayflow.server.model.request.scheduler.SchedulerWorkflowCopyRequest;
import com.rayflow.server.model.request.scheduler.SchedulerSqlValidationPrepareRequest;
import com.rayflow.server.model.response.scheduler.SchedulerDefinitionResponse;
import com.rayflow.server.model.response.scheduler.SchedulerExecutionLogResponse;
import com.rayflow.server.model.response.scheduler.SchedulerExecutionResponse;
import com.rayflow.server.model.request.CancelReasonRequest;
import com.rayflow.server.model.response.scheduler.SchedulerNodeExecutionResponse;
import com.rayflow.server.model.response.scheduler.SchedulerValidationResponse;
import com.rayflow.server.model.response.scheduler.SchedulerSqlValidationTargetResponse;
import com.rayflow.server.model.response.scheduler.SchedulerVersionResponse;
import com.rayflow.server.model.response.scheduler.SchedulerWorkflowResponse;
import com.rayflow.server.model.vo.PageRequestParams;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.service.SchedulerWorkflowExecutionService;
import com.rayflow.server.service.SchedulerWorkflowService;
import com.rayflow.server.service.SchedulerWorkflowSqlValidationService;
import com.rayflow.server.security.RequireLicenseFeature;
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

@Tag(name = "Scheduler Workflow Management")
@RestController
@RequestMapping("/api/scheduler")
@RequireLicenseFeature("advanced_scheduler")
@RequiredArgsConstructor
@RequireWorkspacePermission("scheduler")
public class SchedulerWorkflowController {

    private final SchedulerWorkflowTransferService transferService;

    @Operation(summary = "导出调度工作流", operationId = "exportSchedulerWorkflow")
    @GetMapping("/workflows/{id}/export")
    @RequireWorkspacePermission("scheduler:transfer")
    public R<SchedulerWorkflowBundle> exportWorkflow(@PathVariable Long id) {
        return R.ok(transferService.exportWorkflow(id));
    }

    @Operation(summary = "预览调度工作流导入", operationId = "previewSchedulerWorkflowImport")
    @PostMapping("/workflows:preview-import")
    @RequireWorkspacePermission("scheduler:create")
    public R<SchedulerWorkflowImportPreview> previewImport(
            @Valid @RequestBody SchedulerWorkflowBundle bundle) {
        return R.ok(transferService.preview(bundle));
    }

    @Operation(summary = "导入为暂停且未发布的调度工作流", operationId = "importSchedulerWorkflow")
    @PostMapping("/workflows:import")
    public R<SchedulerWorkflowResponse> importWorkflow(
            @Valid @RequestBody SchedulerWorkflowImportRequest request) {
        return R.ok(transferService.importWorkflow(request));
    }

    private final SchedulerWorkflowService schedulerWorkflowService;
    private final SchedulerWorkflowExecutionService schedulerWorkflowExecutionService;
    private final SchedulerWorkflowSqlValidationService schedulerWorkflowSqlValidationService;

    @Operation(summary = "预检工作流 Flink SQL 校验运行时", operationId = "prepareSchedulerWorkflowSqlValidation")
    @PostMapping("/workflows:prepare-sql-validation")
    @RequireWorkspacePermission("flink-job:run")
    public R<List<SchedulerSqlValidationTargetResponse>> prepareSqlValidation(
            @Valid @RequestBody SchedulerSqlValidationPrepareRequest request) {
        return R.ok(schedulerWorkflowSqlValidationService.prepare(request.getJobIds()));
    }

    @Operation(summary = "查询调度工作流列表", operationId = "listSchedulerWorkflows")
    @GetMapping("/workflows")
    public R<PageResponse<SchedulerWorkflowResponse>> listWorkflows(
            @RequestParam(name = "isPager", defaultValue = "1") int isPager,
            @RequestParam(name = "page", defaultValue = "1") int page,
            @RequestParam(name = "size", defaultValue = "20") int size,
            @RequestParam(name = "keyword", required = false) String keyword,
            @RequestParam(name = "tag", required = false) String tag,
            @RequestParam(name = "status", required = false) String status,
            @RequestParam(name = "latestExecutionStatus", required = false) String latestExecutionStatus,
            @RequestParam(name = "failureStrategy", required = false) String failureStrategy,
            @RequestParam(name = "alertBinding", required = false) String alertBinding,
            @RequestParam(name = "alertChannelId", required = false) Long alertChannelId,
            @RequestParam(name = "sort", required = false) String sort,
            @RequestParam(name = "order", required = false) String order) {
        PageRequestParams pagination = PageRequestParams.of(isPager, page, size);
        return R.ok(schedulerWorkflowService.listWorkflowResponses(
                pagination,
                keyword,
                tag,
                status,
                latestExecutionStatus,
                failureStrategy,
                alertBinding,
                alertChannelId,
                sort,
                order
        ));
    }

    @Operation(summary = "获取调度工作流详情", operationId = "getSchedulerWorkflow")
    @GetMapping("/workflows/{id}")
    public R<SchedulerWorkflowResponse> getWorkflow(@PathVariable Long id) {
        return R.ok(schedulerWorkflowService.toWorkflowResponse(schedulerWorkflowService.getRequired(id)));
    }

    @Operation(summary = "创建调度工作流", operationId = "createSchedulerWorkflow")
    @PostMapping("/workflows")
    public R<SchedulerWorkflowResponse> createWorkflow(@Valid @RequestBody SchedulerWorkflowRequest request) {
        return R.ok(schedulerWorkflowService.createWorkflow(request));
    }

    @Operation(summary = "复制调度工作流为未发布的暂停副本", operationId = "copySchedulerWorkflow")
    @PostMapping("/workflows/{id}:copy")
    public R<SchedulerWorkflowResponse> copyWorkflow(@PathVariable Long id, @Valid @RequestBody SchedulerWorkflowCopyRequest request) {
        return R.ok(schedulerWorkflowService.copyWorkflow(id, request));
    }

    @Operation(summary = "更新调度工作流", operationId = "updateSchedulerWorkflow")
    @PutMapping("/workflows/{id}")
    public R<SchedulerWorkflowResponse> updateWorkflow(@PathVariable Long id, @Valid @RequestBody SchedulerWorkflowRequest request) {
        return R.ok(schedulerWorkflowService.updateWorkflow(id, request));
    }

    @Operation(summary = "删除调度工作流", operationId = "deleteSchedulerWorkflow")
    @DeleteMapping("/workflows/{id}")
    public R<Void> deleteWorkflow(@PathVariable Long id) {
        schedulerWorkflowService.deleteWorkflow(id);
        return R.ok();
    }

    @Operation(summary = "获取调度工作流编排定义", operationId = "getSchedulerWorkflowDefinition")
    @GetMapping("/workflows/{id}/definition")
    public R<SchedulerDefinitionResponse> getDefinition(@PathVariable Long id) {
        return R.ok(schedulerWorkflowService.getDefinition(id));
    }

    @Operation(summary = "保存调度工作流编排定义", operationId = "updateSchedulerWorkflowDefinition")
    @PutMapping("/workflows/{id}/definition")
    public R<SchedulerDefinitionResponse> updateDefinition(@PathVariable Long id, @Valid @RequestBody SchedulerDefinitionRequest request) {
        return R.ok(schedulerWorkflowService.updateDefinition(id, request));
    }

    @Operation(summary = "校验调度工作流编排定义", operationId = "validateSchedulerWorkflow")
    @PostMapping("/workflows/{id}:validate")
    public R<SchedulerValidationResponse> validateWorkflow(@PathVariable Long id) {
        return R.ok(schedulerWorkflowService.validateCurrentDefinition(id));
    }

    @Operation(summary = "发布调度工作流版本", operationId = "publishSchedulerWorkflow")
    @PostMapping("/workflows/{id}:publish")
    public R<SchedulerVersionResponse> publishWorkflow(@PathVariable Long id, @RequestBody(required = false) SchedulerVersionRequest request) {
        return R.ok(schedulerWorkflowService.publishVersion(id, request == null ? null : request.getRemark()));
    }

    @Operation(summary = "手动运行调度工作流", operationId = "runSchedulerWorkflow")
    @PostMapping("/workflows/{id}:run")
    public R<SchedulerExecutionResponse> runWorkflow(@PathVariable Long id, @Valid @RequestBody(required = false) SchedulerRunRequest request) {
        return R.ok(schedulerWorkflowExecutionService.runWorkflow(id, request == null ? null : request.getMode()));
    }

    @Operation(summary = "查询调度工作流版本列表", operationId = "listSchedulerWorkflowVersions")
    @GetMapping("/workflows/{id}/versions")
    public R<List<SchedulerVersionResponse>> listVersions(@PathVariable Long id) {
        return R.ok(schedulerWorkflowService.listVersions(id));
    }

    @Operation(summary = "回滚调度工作流发布版本", operationId = "rollbackSchedulerWorkflowVersion")
    @PostMapping("/workflows/{id}/versions/{versionId}:rollback")
    public R<SchedulerVersionResponse> rollbackVersion(
            @PathVariable Long id,
            @PathVariable Long versionId) {
        return R.ok(schedulerWorkflowService.rollbackVersion(id, versionId));
    }

    @Operation(summary = "查询调度运行实例", operationId = "listSchedulerExecutions")
    @GetMapping("/executions")
    public R<PageResponse<SchedulerExecutionResponse>> listExecutions(
            @RequestParam(name = "isPager", defaultValue = "1") int isPager,
            @RequestParam(name = "page", defaultValue = "1") int page,
            @RequestParam(name = "size", defaultValue = "20") int size,
            @RequestParam(name = "workflowId", required = false) Long workflowId,
            @RequestParam(name = "status", required = false) String status) {
        PageRequestParams pagination = PageRequestParams.of(isPager, page, size);
        if (!pagination.isPaged()) {
            return R.ok(PageResponse.fromList(schedulerWorkflowExecutionService.listExecutionResponses(workflowId, status)));
        }
        return R.ok(PageResponse.fromPage(schedulerWorkflowExecutionService.pageExecutionResponses(pagination.toPage(), workflowId, status)));
    }

    @Operation(summary = "查询调度节点运行明细", operationId = "listSchedulerNodeExecutions")
    @GetMapping("/executions/{id}/nodes")
    public R<List<SchedulerNodeExecutionResponse>> listNodeExecutions(@PathVariable Long id) {
        return R.ok(schedulerWorkflowExecutionService.listNodeExecutions(id).stream()
                .map(SchedulerNodeExecutionResponse::from)
                .toList());
    }

    @Operation(summary = "查询调度运行日志", operationId = "listSchedulerExecutionLogs")
    @GetMapping("/executions/{id}/logs")
    public R<List<SchedulerExecutionLogResponse>> listExecutionLogs(@PathVariable Long id) {
        return R.ok(schedulerWorkflowExecutionService.listExecutionLogs(id).stream()
                .map(SchedulerExecutionLogResponse::from)
                .toList());
    }

    @Operation(summary = "取消调度运行实例", operationId = "cancelSchedulerExecution")
    @PostMapping("/executions/{id}:cancel")
    public R<SchedulerExecutionResponse> cancelExecution(
            @PathVariable Long id,
            @Valid @RequestBody(required = false) CancelReasonRequest request) {
        return R.ok(schedulerWorkflowExecutionService.cancelExecution(id, request == null ? null : request.getReason()));
    }
}
