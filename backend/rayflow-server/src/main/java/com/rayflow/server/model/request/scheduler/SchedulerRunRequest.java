package com.rayflow.server.model.request.scheduler;

import jakarta.validation.constraints.Pattern;
import lombok.Data;

import static com.rayflow.server.model.enums.SchedulerConstants.RUN_MODE_DRAFT;
import static com.rayflow.server.model.enums.SchedulerConstants.RUN_MODE_PATTERN;

@Data
public class SchedulerRunRequest {

    @Pattern(regexp = RUN_MODE_PATTERN, message = "运行模式不合法")
    private String mode = RUN_MODE_DRAFT;
}
