package com.rayflow.server.model.response.flink;
import com.rayflow.server.model.entity.FlinkJobComparisonSource;
import lombok.Builder;
import lombok.Data;
@Data @Builder public class FlinkJobComparisonSourceResponse {
    private Long id; private String sourceName; private String baseUrl; private String workspaceName; private String workspaceSlug; private boolean apiKeyConfigured;
    public static FlinkJobComparisonSourceResponse from(FlinkJobComparisonSource value) {
        return value == null ? null : builder().id(value.getId()).sourceName(value.getSourceName()).baseUrl(value.getBaseUrl())
                .workspaceName(value.getWorkspaceName()).workspaceSlug(value.getWorkspaceSlug())
                .apiKeyConfigured(value.getEncryptedApiKey() != null).build();
    }
}
