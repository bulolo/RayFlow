package com.rayflow.server.model.request.job;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;
// Preserve the published OpenAPI model name for existing SDK consumers.
@io.swagger.v3.oas.annotations.media.Schema(name = "FlinkJobComparisonSourceRequest")
@Data public class JobComparisonSourceRequest {
    @NotBlank @Size(max=128) private String sourceName;
    @NotBlank @Size(max=512) private String baseUrl;
    @Size(max=4096) private String apiKey;
}
