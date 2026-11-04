package com.rayflow.server.controller;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.rayflow.common.result.R;
import com.rayflow.server.model.entity.AuditLogRecord;
import com.rayflow.server.model.request.audit.AuditLogSettingsRequest;
import com.rayflow.server.model.response.audit.AuditLogRecordResponse;
import com.rayflow.server.model.response.audit.AuditLogRecordSummaryResponse;
import com.rayflow.server.model.response.audit.AuditLogSettingsResponse;
import com.rayflow.server.model.vo.PageRequestParams;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.security.RequireWorkspacePermission;
import com.rayflow.server.service.AuditLogService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "Audit Logs")
@RestController
@RequiredArgsConstructor
@RequireWorkspacePermission("audit-log")
public class AuditLogController {
    private final AuditLogService auditLogService;

    @GetMapping("/api/audit-logs/settings")
    @RequireWorkspacePermission("audit-log:read")
    @Operation(summary = "读取当前工作空间审计日志设置", operationId = "getAuditLogSettings")
    public R<AuditLogSettingsResponse> settings() {
        return R.ok(auditLogService.currentSettings());
    }

    @PutMapping("/api/audit-logs/settings")
    @RequireWorkspacePermission("audit-log:manage")
    @Operation(summary = "更新当前工作空间审计日志设置", operationId = "updateAuditLogSettings")
    public R<AuditLogSettingsResponse> updateSettings(@Valid @RequestBody AuditLogSettingsRequest request) {
        return R.ok(auditLogService.updateSettings(request));
    }

    @GetMapping("/api/audit-logs")
    @RequireWorkspacePermission("audit-log:read")
    @Operation(summary = "查询当前工作空间审计日志", operationId = "listAuditLogs")
    public R<PageResponse<AuditLogRecordSummaryResponse>> list(
            @RequestParam(name = "page", defaultValue = "1") int page,
            @RequestParam(name = "size", defaultValue = "20") int size,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String outcome) {
        IPage<AuditLogRecordSummaryResponse> result = auditLogService.pageCurrentTenantRecords(
                PageRequestParams.of(1, page, size).toPage(), keyword, outcome);
        return R.ok(PageResponse.fromPage(result));
    }

    @GetMapping("/api/audit-logs/{id}")
    @RequireWorkspacePermission("audit-log:read")
    @Operation(summary = "读取单条审计日志", operationId = "getAuditLog")
    public R<AuditLogRecordResponse> get(@PathVariable Long id) {
        return R.ok(auditLogService.getCurrentTenantRecord(id));
    }
}
