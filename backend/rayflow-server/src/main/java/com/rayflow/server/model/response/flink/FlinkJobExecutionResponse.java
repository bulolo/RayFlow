package com.rayflow.server.model.response.flink;

import com.rayflow.server.model.entity.FlinkJobExecution;
import lombok.Builder;
import lombok.Data;
import com.rayflow.server.util.SensitiveLogSanitizer;

import java.time.LocalDateTime;

@Data
@Builder
@io.swagger.v3.oas.annotations.media.Schema(name = "JobExecutionResponse")
public class FlinkJobExecutionResponse {

    private Long id;
    private Long jobId;
    private Long versionId;
    private String versionName;
    private String flinkJobId;
    private String k8sDeploymentName;
    private String status;
    private String submitPayload;
    private String errorLog;
    private Long runtimeClusterId;
    private String operatorStatusSnapshot;
    private String cleanupStatus;
    private LocalDateTime cleanupAfter;
    private Integer cleanupAttempts;
    private LocalDateTime cleanupCompletedAt;
    private String cleanupError;
    private LocalDateTime startTime;
    private LocalDateTime endTime;
    private Long duration;
    private Long createdBy;
    private String creatorName;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    public static FlinkJobExecutionResponse from(FlinkJobExecution execution) {
        return from(execution, null);
    }

    public static FlinkJobExecutionResponse from(FlinkJobExecution execution, String creatorName) {
        if (execution == null) return null;
        return FlinkJobExecutionResponse.builder()
                .id(execution.getId())
                .jobId(execution.getJobId())
                .versionId(execution.getVersionId())
                .versionName(execution.getVersionName())
                .flinkJobId(execution.getFlinkJobId())
                .k8sDeploymentName(execution.getK8sDeploymentName())
                .status(execution.getStatus())
                .submitPayload(SensitiveLogSanitizer.sanitize(execution.getSubmitPayload()))
                .errorLog(execution.getErrorLog())
                .runtimeClusterId(execution.getRuntimeClusterId())
                .operatorStatusSnapshot(execution.getOperatorStatusSnapshot())
                .cleanupStatus(execution.getCleanupStatus())
                .cleanupAfter(execution.getCleanupAfter())
                .cleanupAttempts(execution.getCleanupAttempts())
                .cleanupCompletedAt(execution.getCleanupCompletedAt())
                .cleanupError(execution.getCleanupError())
                .startTime(execution.getStartTime())
                .endTime(execution.getEndTime())
                .duration(execution.getDuration())
                .createdBy(execution.getCreatedBy())
                .creatorName(creatorName)
                .createdAt(execution.getCreatedAt())
                .updatedAt(execution.getUpdatedAt())
                .build();
    }
}
