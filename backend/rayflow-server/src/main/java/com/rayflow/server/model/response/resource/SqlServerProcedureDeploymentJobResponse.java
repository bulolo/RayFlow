package com.rayflow.server.model.response.resource;

import lombok.Builder;
import lombok.Data;
import java.time.LocalDateTime;
import java.util.List;

@Data @Builder
public class SqlServerProcedureDeploymentJobResponse {
    private Long id;
    private String jobName;
    private String groupName;
    private String sqlContent;
    private String procedureSchema;
    private String procedureName;
    private String status;
    private String description;
    private List<Deployment> deployments;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    @Data @Builder
    public static class Deployment {
        private Long dataSourceId;
        private String dataSourceName;
        private String deploymentStatus;
        private String lastError;
        private LocalDateTime deployedAt;
    }

}
