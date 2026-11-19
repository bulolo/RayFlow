package com.rayflow.server.model.response.system;

import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.service.SystemDefaultsService;
import lombok.Builder;
import lombok.Data;

@Data
@Builder
public class SystemDefaultsResponse {

    private Integer previewParallelism;
    private Integer previewTimeoutSeconds;
    private Integer defaultParallelism;
    private Integer savepointRetention;
    private Integer checkpointRetention;
    private Integer checkpointHistoryRetention;
    private Integer jobVersionRetention;
    private Integer workflowVersionRetention;
    private Integer jobExecutionRetention;
    private Boolean blockFlinkSqlDropTable;

    public static SystemDefaultsResponse from(Tenant tenant) {
        return SystemDefaultsResponse.builder()
                .previewParallelism(defaultNumber(tenant.getPreviewParallelism(), 1))
                .previewTimeoutSeconds(defaultNumber(tenant.getPreviewTimeoutSeconds(), 60))
                .defaultParallelism(defaultNumber(tenant.getDefaultParallelism(), SystemDefaultsService.DEFAULT_PARALLELISM))
                .savepointRetention(defaultNumber(tenant.getSavepointRetention(), SystemDefaultsService.DEFAULT_SAVEPOINT_RETENTION))
                .checkpointRetention(defaultNumber(tenant.getCheckpointRetention(), SystemDefaultsService.DEFAULT_CHECKPOINT_RETENTION))
                .checkpointHistoryRetention(defaultNumber(tenant.getCheckpointHistoryRetention(), SystemDefaultsService.DEFAULT_CHECKPOINT_HISTORY_RETENTION))
                .jobVersionRetention(defaultNumber(tenant.getJobVersionRetention(), SystemDefaultsService.DEFAULT_JOB_VERSION_RETENTION))
                .workflowVersionRetention(defaultNumber(tenant.getWorkflowVersionRetention(), SystemDefaultsService.DEFAULT_WORKFLOW_VERSION_RETENTION))
                .jobExecutionRetention(defaultNumber(tenant.getJobExecutionRetention(), SystemDefaultsService.DEFAULT_JOB_EXECUTION_RETENTION))
                .blockFlinkSqlDropTable(Boolean.TRUE.equals(tenant.getBlockFlinkSqlDropTable()))
                .build();
    }

    private static Integer defaultNumber(Integer value, int fallback) {
        return value == null || value < 1 ? fallback : value;
    }
}
