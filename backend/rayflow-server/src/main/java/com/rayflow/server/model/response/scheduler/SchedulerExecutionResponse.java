package com.rayflow.server.model.response.scheduler;

import com.rayflow.server.model.entity.SchedulerExecution;
import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@Builder
public class SchedulerExecutionResponse {

    private Long id;
    private Long workflowId;
    private Long versionId;
    private String triggerType;
    private String status;
    private String message;
    private LocalDateTime startedAt;
    private LocalDateTime finishedAt;
    private Long createdBy;
    private String creatorName;
    private LocalDateTime createdAt;

    public static SchedulerExecutionResponse from(SchedulerExecution execution) {
        return from(execution, null);
    }

    public static SchedulerExecutionResponse from(SchedulerExecution execution, String creatorName) {
        return SchedulerExecutionResponse.builder()
                .id(execution.getId())
                .workflowId(execution.getWorkflowId())
                .versionId(execution.getVersionId())
                .triggerType(execution.getTriggerType())
                .status(execution.getStatus())
                .message(execution.getMessage())
                .startedAt(execution.getStartedAt())
                .finishedAt(execution.getFinishedAt())
                .createdBy(execution.getCreatedBy())
                .creatorName(creatorName)
                .createdAt(execution.getCreatedAt())
                .build();
    }
}
