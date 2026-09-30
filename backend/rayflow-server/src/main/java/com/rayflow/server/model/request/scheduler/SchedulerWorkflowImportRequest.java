package com.rayflow.server.model.request.scheduler;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import lombok.Data;
import java.util.Map;

@Data
public class SchedulerWorkflowImportRequest {
    @NotNull @Valid private SchedulerWorkflowBundle bundle;
    @NotBlank @Size(max = 256) private String workflowName;
    @NotNull @Size(max = 500) private Map<String, Long> jobMappings;
    private Long alertChannelId;
    private boolean omitAlertChannel;
}
