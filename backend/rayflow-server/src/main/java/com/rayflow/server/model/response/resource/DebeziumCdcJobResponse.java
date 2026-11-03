package com.rayflow.server.model.response.resource;

import com.rayflow.server.model.entity.DebeziumCdcJob;
import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

@Data
@Builder
public class DebeziumCdcJobResponse {

    private Long id;
    private String jobName;
    private String connectorClass;
    private String config;
    private String status;
    private String description;
    private String cdcStatus;
    private Object cdcDetail;
    private LocalDateTime cdcCheckedAt;
    private Long createdBy;
    private String creatorName;
    private Long updatedBy;
    private String updaterName;
    private List<DebeziumDeployment> deployments;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    public static DebeziumCdcJobResponse from(DebeziumCdcJob job) {
        return DebeziumCdcJobResponse.builder()
                .id(job.getId())
                .jobName(job.getJobName())
                .connectorClass(job.getConnectorClass())
                .config(job.getConfig())
                .status(job.getStatus())
                .description(job.getDescription())
                .cdcStatus(job.getCdcStatus())
                .cdcDetail(null)
                .cdcCheckedAt(job.getCdcCheckedAt())
                .createdBy(job.getCreatedBy())
                .updatedBy(job.getUpdatedBy())
                .deployments(List.of())
                .createdAt(job.getCreatedAt())
                .updatedAt(job.getUpdatedAt())
                .build();
    }

    @Data
    @Builder
    public static class CdcCheckResult {
        private Long jobId;
        private String jobName;
        private String cdcStatus;
        private List<Map<String, Object>> detail;
        private LocalDateTime checkedAt;
    }

    @Data
    @Builder
    public static class DebeziumDeployment {
        private Long id;
        private Long jobId;
        private Long connectorId;
        private String connectorName;
        private String connectUrl;
        private String remoteName;
        private String deploymentStatus;
        private String remoteState;
        private String lastError;
        private LocalDateTime deployedAt;
        private LocalDateTime updatedAt;
    }
}
