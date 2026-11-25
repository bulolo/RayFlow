package com.rayflow.server.model.response.job;

import lombok.Builder;
import lombok.Data;

@Data
@Builder
public class JobLineageResponse {
    private Long jobId;
    private Long jobDisplayId;
    private String jobName;
    private String jobType;
    private String runtimeModeSnapshot;
    private String status;
    private String sourceTable;
    private String sourceType;
    private String targetTable;
    private Integer statementIndex;
}
