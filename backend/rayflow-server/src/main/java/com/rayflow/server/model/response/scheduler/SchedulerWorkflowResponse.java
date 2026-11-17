package com.rayflow.server.model.response.scheduler;

import com.rayflow.server.model.entity.SchedulerWorkflow;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class SchedulerWorkflowResponse {

    private Long id;
    private String workflowName;
    private String description;
    private String tags;
    private String cron;
    private String period;
    private String timezone;
    private String status;
    private String executionMode;
    private String failureStrategy;
    private String concurrentPolicy;
    private Long alertChannelId;
    @Schema(description = "工作流级告警触发策略，逗号分隔，可选值: FAILED,CANCELED,SUCCESS,TRIGGER_FAILED", example = "FAILED,CANCELED,TRIGGER_FAILED")
    private String alertRule;
    private Integer nodeCount;
    private String latestVersion;
    private String latestExecutionStatus;
    private Long createdBy;
    private String creatorName;
    private LocalDateTime lastRunTime;
    private LocalDateTime nextRunTime;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    public static SchedulerWorkflowResponse from(SchedulerWorkflow workflow, int nodeCount, String latestVersion, String latestExecutionStatus) {
        return from(workflow, nodeCount, latestVersion, latestExecutionStatus, null);
    }

    public static SchedulerWorkflowResponse from(SchedulerWorkflow workflow, int nodeCount, String latestVersion, String latestExecutionStatus, String creatorName) {
        return SchedulerWorkflowResponse.builder()
                .id(workflow.getId())
                .workflowName(workflow.getWorkflowName())
                .description(workflow.getDescription())
                .tags(workflow.getTags())
                .cron(workflow.getCron())
                .period(workflow.getPeriod())
                .timezone(workflow.getTimezone())
                .status(workflow.getStatus())
                .executionMode(workflow.getExecutionMode())
                .failureStrategy(workflow.getFailureStrategy())
                .concurrentPolicy(workflow.getConcurrentPolicy())
                .alertChannelId(workflow.getAlertChannelId())
                .alertRule(workflow.getAlertRule())
                .nodeCount(nodeCount)
                .latestVersion(latestVersion)
                .latestExecutionStatus(latestExecutionStatus)
                .createdBy(workflow.getCreatedBy())
                .creatorName(creatorName)
                .lastRunTime(workflow.getLastRunTime())
                .nextRunTime(workflow.getNextRunTime())
                .createdAt(workflow.getCreatedAt())
                .updatedAt(workflow.getUpdatedAt())
                .build();
    }
}
