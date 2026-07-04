package com.rayflow.server.model.response.resource;

import com.rayflow.server.model.entity.FlinkJarResource;
import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@Builder
public class FlinkJarResourceResponse {

    private Long id;
    private String resourceName;
    private String resourceVersion;
    private String purpose;
    private String compatibleFlinkVersion;
    private String storageType;
    private String storageUri;
    private String bindingScope;
    private Long boundRuntimeId;
    private String checksum;
    private String status;
    private String description;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    public static FlinkJarResourceResponse from(FlinkJarResource resource) {
        return FlinkJarResourceResponse.builder()
                .id(resource.getId())
                .resourceName(resource.getResourceName())
                .resourceVersion(resource.getResourceVersion())
                .purpose(resource.getPurpose())
                .compatibleFlinkVersion(resource.getCompatibleFlinkVersion())
                .storageType(resource.getStorageType())
                .storageUri(resource.getStorageUri())
                .bindingScope(resource.getBindingScope())
                .boundRuntimeId(resource.getBoundRuntimeId())
                .checksum(resource.getChecksum())
                .status(resource.getStatus())
                .description(resource.getDescription())
                .createdAt(resource.getCreatedAt())
                .updatedAt(resource.getUpdatedAt())
                .build();
    }
}
