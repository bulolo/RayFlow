package com.rayflow.server.model.request.flink;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;
@Data public class FlinkJobComparisonSourceRequest {
    @NotBlank @Size(max=128) private String sourceName;
    @NotBlank @Size(max=512) private String baseUrl;
    @NotBlank @Size(max=64) private String workspaceSlug;
    @Size(max=4096) private String apiKey;
}
