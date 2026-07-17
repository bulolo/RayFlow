package com.rayflow.server.model.response.scheduler;

import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import lombok.AllArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class SchedulerDefinitionResponse {

    private SchedulerWorkflowResponse workflow;
    private List<SchedulerNodeResponse> nodes;
    private List<SchedulerEdgeResponse> edges;
    private List<SchedulerVariableResponse> variables;
}
