package com.rayflow.server.controller;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.R;
import com.rayflow.common.result.ResultCode;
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
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.DateTimeException;
import java.time.format.DateTimeParseException;
import jakarta.validation.Valid;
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
            @Parameter(description = "页码，从 1 开始", schema = @Schema(type = "integer", format = "int32", minimum = "1", defaultValue = "1"))
            @RequestParam(name = "page", defaultValue = "1") int page,
            @Parameter(description = "每页条数，范围 1–500", schema = @Schema(type = "integer", format = "int32", minimum = "1", maximum = "500", defaultValue = "20"))
            @RequestParam(name = "size", defaultValue = "20") int size,
            @Parameter(description = "关键词，最多 128 个字符", schema = @Schema(maxLength = 128))
            @RequestParam(required = false) String keyword,
            @Parameter(description = "结果筛选", schema = @Schema(allowableValues = {"SUCCESS", "FAILED"}))
            @RequestParam(required = false) String outcome,
            @Parameter(description = "操作人名称，支持包含匹配，最多 128 个字符", schema = @Schema(maxLength = 128))
            @RequestParam(required = false) String actor,
            @Parameter(description = "对象类型，精确匹配，最多 96 个字符", schema = @Schema(maxLength = 96))
            @RequestParam(required = false) String resourceType,
            @Parameter(description = "开始日期，包含当天，格式 YYYY-MM-DD", schema = @Schema(type = "string", format = "date"))
            @RequestParam(required = false) String fromDate,
            @Parameter(description = "结束日期，包含当天，格式 YYYY-MM-DD", schema = @Schema(type = "string", format = "date"))
            @RequestParam(required = false) String toDate,
            @Parameter(description = "日期筛选使用的 IANA 时区，默认 UTC")
            @RequestParam(required = false) String timeZone) {
        LocalDate from = parseDate(fromDate, "fromDate");
        LocalDate to = parseDate(toDate, "toDate");
        ZoneId zone = parseZoneId(timeZone);
        if (from != null && to != null && from.isAfter(to)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "开始日期不能晚于结束日期");
        }
        if (from != null && to != null && to.toEpochDay() - from.toEpochDay() > 3660) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "审计日志日期范围不能超过 10 年");
        }
        if (outcome != null && !outcome.isBlank()
                && !"SUCCESS".equalsIgnoreCase(outcome) && !"FAILED".equalsIgnoreCase(outcome)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "outcome 仅支持 SUCCESS 或 FAILED");
        }
        validateLength(keyword, "keyword", 128);
        validateLength(actor, "actor", 128);
        validateLength(resourceType, "resourceType", 96);
        LocalDateTime fromUtc = from == null ? null : toUtcStartOfDay(from, zone);
        LocalDateTime toUtcExclusive = to == null ? null : toUtcStartOfNextDay(to, zone);
        IPage<AuditLogRecordSummaryResponse> result = auditLogService.pageCurrentTenantRecords(
                PageRequestParams.of(1, page, size).toPage(), keyword, outcome, actor, resourceType,
                fromUtc, toUtcExclusive);
        return R.ok(PageResponse.fromPage(result));
    }

    private static LocalDate parseDate(String value, String name) {
        if (value == null || value.isBlank()) return null;
        try {
            return LocalDate.parse(value.trim());
        } catch (DateTimeParseException e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), name + " 必须使用 YYYY-MM-DD 格式");
        }
    }

    private static void validateLength(String value, String name, int maximum) {
        if (value != null && value.trim().length() > maximum) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), name + " 最多允许 " + maximum + " 个字符");
        }
    }

    private static ZoneId parseZoneId(String value) {
        if (value == null || value.isBlank()) return ZoneOffset.UTC;
        if (value.trim().length() > 64) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "timeZone 最多允许 64 个字符");
        }
        try {
            return ZoneId.of(value.trim());
        } catch (DateTimeException e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "timeZone 必须是有效的 IANA 时区");
        }
    }

    private static LocalDateTime toUtcStartOfDay(LocalDate date, ZoneId zone) {
        try {
            return date.atStartOfDay(zone).withZoneSameInstant(ZoneOffset.UTC).toLocalDateTime();
        } catch (DateTimeException e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "fromDate 超出支持的日期范围");
        }
    }

    private static LocalDateTime toUtcStartOfNextDay(LocalDate date, ZoneId zone) {
        try {
            return date.plusDays(1).atStartOfDay(zone).withZoneSameInstant(ZoneOffset.UTC).toLocalDateTime();
        } catch (DateTimeException e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "toDate 超出支持的日期范围");
        }
    }

    @GetMapping("/api/audit-logs/{id}")
    @RequireWorkspacePermission("audit-log:read")
    @Operation(summary = "读取单条审计日志", operationId = "getAuditLog")
    public R<AuditLogRecordResponse> get(@PathVariable Long id) {
        return R.ok(auditLogService.getCurrentTenantRecord(id));
    }
}
