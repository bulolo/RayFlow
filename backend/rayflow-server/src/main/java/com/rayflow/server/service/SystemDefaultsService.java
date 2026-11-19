package com.rayflow.server.service;

import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.request.system.SystemDefaultsRequest;
import com.rayflow.server.model.response.system.SystemDefaultsResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class SystemDefaultsService {

    public static final int DEFAULT_PARALLELISM = 1;
    public static final int DEFAULT_SAVEPOINT_RETENTION = 5;
    public static final int DEFAULT_CHECKPOINT_RETENTION = 10;
    public static final int DEFAULT_CHECKPOINT_HISTORY_RETENTION = 10;
    public static final int DEFAULT_JOB_VERSION_RETENTION = 5;
    public static final int DEFAULT_WORKFLOW_VERSION_RETENTION = 5;
    public static final int DEFAULT_JOB_EXECUTION_RETENTION = 10;

    private final TenantAccessService tenantAccessService;
    private final TenantService tenantService;

    public SystemDefaultsResponse getCurrentTenantDefaults() {
        return SystemDefaultsResponse.from(tenantAccessService.requireCurrentTenant());
    }

    public SystemDefaultsResponse updateCurrentTenantDefaults(SystemDefaultsRequest request) {
        Tenant tenant = tenantAccessService.requireCurrentTenant();
        if (request.getPreviewParallelism() != null) {
            tenant.setPreviewParallelism(request.getPreviewParallelism());
        }
        if (request.getPreviewTimeoutSeconds() != null) {
            tenant.setPreviewTimeoutSeconds(request.getPreviewTimeoutSeconds());
        }
        tenant.setDefaultParallelism(normalize(request.getDefaultParallelism(), DEFAULT_PARALLELISM));
        tenant.setSavepointRetention(normalize(request.getSavepointRetention(), DEFAULT_SAVEPOINT_RETENTION));
        int checkpointRetention = normalize(request.getCheckpointRetention(), DEFAULT_CHECKPOINT_RETENTION);
        tenant.setCheckpointRetention(checkpointRetention);
        int checkpointHistoryRetention = normalize(request.getCheckpointHistoryRetention(), DEFAULT_CHECKPOINT_HISTORY_RETENTION);
        tenant.setCheckpointHistoryRetention(Math.min(checkpointHistoryRetention, checkpointRetention));
        tenant.setJobVersionRetention(normalize(request.getJobVersionRetention(), DEFAULT_JOB_VERSION_RETENTION));
        tenant.setWorkflowVersionRetention(normalize(request.getWorkflowVersionRetention(), DEFAULT_WORKFLOW_VERSION_RETENTION));
        tenant.setJobExecutionRetention(normalize(request.getJobExecutionRetention(), DEFAULT_JOB_EXECUTION_RETENTION));
        if (request.getBlockFlinkSqlDropTable() != null) {
            tenant.setBlockFlinkSqlDropTable(request.getBlockFlinkSqlDropTable());
        }
        tenantService.updateById(tenant);
        return SystemDefaultsResponse.from(tenant);
    }

    public boolean isFlinkSqlDropTableBlocked(Long tenantId) {
        return Boolean.TRUE.equals(tenantService.getRequiredById(tenantId).getBlockFlinkSqlDropTable());
    }

    public int jobVersionRetention(Long tenantId) {
        Tenant tenant = tenantService.getRequiredById(tenantId);
        return normalize(tenant.getJobVersionRetention(), DEFAULT_JOB_VERSION_RETENTION);
    }

    public int workflowVersionRetention(Long tenantId) {
        Tenant tenant = tenantService.getRequiredById(tenantId);
        return normalize(tenant.getWorkflowVersionRetention(), DEFAULT_WORKFLOW_VERSION_RETENTION);
    }

    public int savepointRetention(Long tenantId) {
        Tenant tenant = tenantService.getRequiredById(tenantId);
        return normalize(tenant.getSavepointRetention(), DEFAULT_SAVEPOINT_RETENTION);
    }

    public int checkpointRetention(Long tenantId) {
        Tenant tenant = tenantService.getRequiredById(tenantId);
        return normalize(tenant.getCheckpointRetention(), DEFAULT_CHECKPOINT_RETENTION);
    }

    public int checkpointHistoryRetention(Long tenantId) {
        Tenant tenant = tenantService.getRequiredById(tenantId);
        return normalize(tenant.getCheckpointHistoryRetention(), DEFAULT_CHECKPOINT_HISTORY_RETENTION);
    }

    public int jobExecutionRetention(Long tenantId) {
        Tenant tenant = tenantService.getRequiredById(tenantId);
        return normalize(tenant.getJobExecutionRetention(), DEFAULT_JOB_EXECUTION_RETENTION);
    }

    private static int normalize(Integer value, int fallback) {
        return value == null || value < 1 ? fallback : value;
    }
}
