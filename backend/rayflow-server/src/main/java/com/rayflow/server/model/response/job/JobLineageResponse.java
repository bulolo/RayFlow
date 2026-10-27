package com.rayflow.server.model.response.job;

import lombok.Builder;
import lombok.Data;

@Data
@Builder
public class JobLineageResponse {
    private Long jobId;
    private String jobName;
    private String sourceTable;
    private String targetTable;
    private Integer statementIndex;
}
