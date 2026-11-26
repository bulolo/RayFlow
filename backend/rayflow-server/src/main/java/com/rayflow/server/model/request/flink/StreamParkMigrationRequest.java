package com.rayflow.server.model.request.flink;

import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.util.List;
import java.util.Map;

@Data
public class StreamParkMigrationRequest {
    @NotEmpty @Size(max = 2000) private List<@NotBlank @Size(max = 255) String> jobNames;
    private Long clusterId;
    private Boolean rewriteLegacyWarehouse;
    @Size(max = 2000) private List<@NotBlank @Size(max = 255) String> overwriteJobNames;
    @Size(max = 2000) private Map<String, Long> targetClusterIds;
}
