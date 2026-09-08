package com.rayflow.server.model.response.job;
import com.rayflow.server.model.entity.JobComparisonSource;
import lombok.Builder;
import lombok.Data;
// Preserve the published OpenAPI model name for existing SDK consumers.
@io.swagger.v3.oas.annotations.media.Schema(name = "FlinkJobComparisonSourceResponse")
@Data @Builder public class JobComparisonSourceResponse {
    private Long id; private String sourceName; private String baseUrl; private String workspaceName; private String workspaceSlug; private boolean apiKeyConfigured;
    public static JobComparisonSourceResponse from(JobComparisonSource value) {
        return value == null ? null : builder().id(value.getId()).sourceName(value.getSourceName()).baseUrl(value.getBaseUrl())
                .workspaceName(value.getWorkspaceName()).workspaceSlug(value.getWorkspaceSlug())
                .apiKeyConfigured(value.getEncryptedApiKey() != null).build();
    }
}
