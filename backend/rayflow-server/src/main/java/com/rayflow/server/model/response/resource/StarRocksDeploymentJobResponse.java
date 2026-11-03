package com.rayflow.server.model.response.resource;

import com.rayflow.server.model.entity.StarRocksDeploymentJob;
import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

@Data
@Builder
public class StarRocksDeploymentJobResponse {

    private Long id;
    private String jobName;
    private String groupName;
    private Integer sortOrder;
    private String objectType;
    private String databaseName;
    private String sqlContent;
    private String status;
    private String description;
    private Long createdBy;
    private String creatorName;
    private Long updatedBy;
    private String updaterName;
    private List<StarRocksDeployment> deployments;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    public static StarRocksDeploymentJobResponse from(StarRocksDeploymentJob job) {
        return StarRocksDeploymentJobResponse.builder()
                .id(job.getId())
                .jobName(job.getJobName())
                .groupName(job.getGroupName())
                .sortOrder(job.getSortOrder())
                .objectType(job.getObjectType())
                .databaseName(job.getDatabaseName())
                .sqlContent(job.getSqlContent())
                .status(job.getStatus())
                .description(job.getDescription())
                .createdBy(job.getCreatedBy())
                .updatedBy(job.getUpdatedBy())
                .deployments(List.of())
                .createdAt(job.getCreatedAt())
                .updatedAt(job.getUpdatedAt())
                .build();
    }

    @Data
    @Builder
    public static class StarRocksDeployment {
        private Long id;
        private Long jobId;
        private Long connectionId;
        private String connectionName;
        private String feAddress;
        private Integer queryPort;
        private String objectName;
        private String deploymentStatus;
        private String lastError;
        private LocalDateTime deployedAt;
        private LocalDateTime checkedAt;
        private LocalDateTime updatedAt;
    }
}
