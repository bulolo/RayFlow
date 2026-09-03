package com.rayflow.server.model.response.flink;

import lombok.Builder;
import lombok.Data;

@Data
@Builder
public class StreamParkSourceJobResponse {
    private String jobName;
    private String jobType;
    private String tags;
    private String description;
    private Integer parallelism;

}
