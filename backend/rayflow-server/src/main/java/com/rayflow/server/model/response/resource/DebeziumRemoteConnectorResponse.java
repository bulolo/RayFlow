package com.rayflow.server.model.response.resource;

import lombok.Builder;
import lombok.Data;

import java.util.List;

@Data
@Builder
public class DebeziumRemoteConnectorResponse {

    private String name;
    private String connectorClass;
    private String type;
    private String state;
    private String workerId;
    private Long associatedJobId;
    private String associatedJobName;
    private List<Task> tasks;

    @Data
    @Builder
    public static class Task {
        private Integer id;
        private String state;
        private String workerId;
        private String trace;
    }
}
