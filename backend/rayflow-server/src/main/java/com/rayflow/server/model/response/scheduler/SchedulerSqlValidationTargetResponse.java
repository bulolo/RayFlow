package com.rayflow.server.model.response.scheduler;

import lombok.Builder;
import lombok.Data;

@Data
@Builder
public class SchedulerSqlValidationTargetResponse {

    private Long jobId;
    private String jobName;
    private String versionName;
    private String status;
    private String message;
    private Long clusterId;
    private String runtimeName;
    private String runtimeMode;
    private String sql;
}
