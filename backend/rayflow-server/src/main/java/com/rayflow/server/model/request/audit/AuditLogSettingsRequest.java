package com.rayflow.server.model.request.audit;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

@Data
public class AuditLogSettingsRequest {
    @NotNull
    private Boolean enabled;

    @NotNull
    @Min(value = 30, message = "审计日志至少保留 30 天")
    @Max(value = 3650, message = "审计日志最多保留 3650 天")
    private Integer retentionDays;
}
