package com.rayflow.server.model.request.scheduler;

import com.rayflow.server.model.enums.JobTypeCompatibility;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import lombok.Data;
import java.util.List;

@Data
public class SchedulerWorkflowBundle {
    @NotNull @Pattern(regexp = "rayflow-scheduler-workflow")
    private String format;
    @NotNull @Min(2) @Max(2)
    private Integer formatVersion;
    @NotNull @Valid
    private SchedulerWorkflowRequest workflow;
    @NotNull @Valid
    private SchedulerDefinitionRequest definition;
    @NotNull @Size(max = 500) @Valid
    private List<Binding> bindings;
    @Valid
    private ChannelReference alertChannel;

    @Data
    public static class Binding {
        @NotBlank private String nodeKey;
        @NotBlank private String jobName;
        @NotBlank @Pattern(regexp = "SQL|JAR|SHELL|DB_SQL") private String jobType;

        public void setJobType(String jobType) {
            this.jobType = JobTypeCompatibility.normalizeType(jobType);
        }
        private String runtimeMode;
    }
    @Data
    public static class ChannelReference {
        @NotBlank private String name;
        @NotBlank private String type;
    }
}
