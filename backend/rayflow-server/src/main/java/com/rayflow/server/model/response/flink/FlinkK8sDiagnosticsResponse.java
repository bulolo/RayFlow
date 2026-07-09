package com.rayflow.server.model.response.flink;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class FlinkK8sDiagnosticsResponse {

    private Boolean available;
    private String message;
    private String namespaceName;
    private String deploymentName;
    private String operatorStatus;
    private String jobState;
    private String lifecycleState;
    private String jobManagerDeploymentStatus;
    private String error;
    private String image;
    private String jarUri;
    private String entryClass;
    private Integer parallelism;
    private String upgradeMode;
    private String jobManagerMemory;
    private String jobManagerCpu;
    private String taskManagerMemory;
    private String taskManagerCpu;
    private String taskSlots;
    private List<PodStatus> pods;
    private List<K8sEvent> events;
    private String jobManagerLog;
    private String manifest;

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class PodStatus {
        private String name;
        private String phase;
        private Boolean ready;
        private Integer restartCount;
        private String reason;
        private String message;
        private String nodeName;
        private String startTime;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class K8sEvent {
        private String type;
        private String reason;
        private String message;
        private String involvedObjectKind;
        private String involvedObjectName;
        private String timestamp;
        private Integer count;
    }
}
