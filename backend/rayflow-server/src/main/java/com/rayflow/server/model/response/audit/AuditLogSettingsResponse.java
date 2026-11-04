package com.rayflow.server.model.response.audit;

import lombok.Builder;
import lombok.Data;

@Data
@Builder
public class AuditLogSettingsResponse {
    private Long tenantId;
    private String workspaceName;
    private String workspaceSlug;
    private Boolean enabled;
    private Integer retentionDays;
    private Long recordCount;
}
