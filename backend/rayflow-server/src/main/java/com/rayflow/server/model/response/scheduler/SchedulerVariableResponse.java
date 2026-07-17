package com.rayflow.server.model.response.scheduler;

import com.rayflow.server.model.entity.SchedulerWorkflowVariable;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class SchedulerVariableResponse {

    private Long id;
    private String variableKey;
    private String variableValue;

    public static SchedulerVariableResponse from(SchedulerWorkflowVariable variable) {
        return SchedulerVariableResponse.builder()
                .id(variable.getId())
                .variableKey(variable.getVariableKey())
                .variableValue(variable.getVariableValue())
                .build();
    }
}
