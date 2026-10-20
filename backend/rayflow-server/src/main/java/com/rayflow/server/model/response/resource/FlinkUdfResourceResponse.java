package com.rayflow.server.model.response.resource;

import com.rayflow.server.model.entity.FlinkUdfResource;
import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@Builder
public class FlinkUdfResourceResponse {
    private Long id;
    private String udfName;
    private String udfVersion;
    private String className;
    private String functionKind;
    private String sourceCode;
    private String compatibleFlinkVersion;
    private String buildLog;
    private Long jarResourceId;
    private String jarChecksum;
    private String jarStorageUri;
    private Boolean systemBuiltIn;
    private LocalDateTime createdAt;

    public static FlinkUdfResourceResponse from(FlinkUdfResource resource, String checksum, String storageUri) {
        return FlinkUdfResourceResponse.builder()
                .id(resource.getId())
                .udfName(resource.getUdfName())
                .udfVersion(resource.getUdfVersion())
                .className(resource.getClassName())
                .functionKind(resource.getFunctionKind())
                .sourceCode(resource.getSourceCode())
                .compatibleFlinkVersion(resource.getCompatibleFlinkVersion())
                .buildLog(resource.getBuildLog())
                .jarResourceId(resource.getJarResourceId())
                .jarChecksum(checksum)
                .jarStorageUri(storageUri)
                .systemBuiltIn(Boolean.TRUE.equals(resource.getSystemBuiltIn()))
                .createdAt(resource.getCreatedAt())
                .build();
    }
}
