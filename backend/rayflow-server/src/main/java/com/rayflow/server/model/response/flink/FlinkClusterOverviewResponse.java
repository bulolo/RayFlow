package com.rayflow.server.model.response.flink;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Builder;
import lombok.Data;

@Data
@Builder
@Schema(name = "FlinkRuntimeOverviewResponse")
public class FlinkClusterOverviewResponse {
    private Integer taskmanagers;
    private Integer slotsTotal;
    private Integer slotsAvailable;
    private Integer jobsRunning;
    private Integer jobsFinished;
    private Integer jobsFailed;
}
