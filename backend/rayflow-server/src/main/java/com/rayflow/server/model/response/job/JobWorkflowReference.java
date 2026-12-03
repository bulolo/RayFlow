package com.rayflow.server.model.response.job;

import java.time.LocalDateTime;

public record JobWorkflowReference(
        Long workflowId,
        String workflowName,
        String cron,
        String period,
        String status,
        LocalDateTime nextRunTime) {
}
