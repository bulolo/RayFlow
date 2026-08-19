package com.rayflow.server.model.response.flink;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Builder;
import lombok.Data;

@Data
@Builder
@Schema(name = "FlinkRuntimeLogContentResponse")
public class FlinkRuntimeLogContentResponse {
    private String processType;
    private String processId;
    private String fileName;
    private String content;
    private boolean truncated;
}
