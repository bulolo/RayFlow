package com.rayflow.server.model.response.scheduler;

import lombok.Data;
import java.util.List;

@Data
public class SchedulerWorkflowImportPreview {
    private List<JobOption> jobs;
    private List<ChannelOption> channels;
    private boolean nameConflict;
    public record JobOption(Long id, String name, String type, String runtimeMode) {}
    public record ChannelOption(Long id, String name, String type) {}
}
