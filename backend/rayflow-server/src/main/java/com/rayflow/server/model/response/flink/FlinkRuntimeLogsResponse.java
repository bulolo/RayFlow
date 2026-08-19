package com.rayflow.server.model.response.flink;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Builder;
import lombok.Data;

import java.util.List;

@Data
@Builder
@Schema(name = "FlinkRuntimeLogsResponse")
public class FlinkRuntimeLogsResponse {
    private List<ProcessLog> processes;

    @Data
    @Builder
    @Schema(name = "FlinkRuntimeLogProcessResponse")
    public static class ProcessLog {
        private String processType;
        private String processId;
        private String displayName;
        private List<LogFile> files;
        private String error;
    }

    @Data
    @Builder
    @Schema(name = "FlinkRuntimeLogFileResponse")
    public static class LogFile {
        private String name;
        private Long size;
    }
}
