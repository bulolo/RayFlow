package com.rayflow.server.model.response.flink;

import com.rayflow.server.model.entity.FlinkJobVersion;
import lombok.Builder;
import lombok.Data;

@Data
@Builder
public class FlinkJobVersionImageBuildResponse {

    private Long versionId;
    private Integer versionNo;
    private String versionName;
    private String imageUri;
    private String imageDigest;
    private String imagePublishStatus;
    private String imagePublishLog;
    private String imageBuildTaskId;

    public static FlinkJobVersionImageBuildResponse from(FlinkJobVersion version) {
        return FlinkJobVersionImageBuildResponse.builder()
                .versionId(version.getId())
                .versionNo(version.getVersionNo())
                .versionName(version.getVersionName())
                .imageUri(version.getImageUri())
                .imageDigest(version.getImageDigest())
                .imagePublishStatus(version.getImagePublishStatus())
                .imagePublishLog(version.getImagePublishLog())
                .imageBuildTaskId(version.getImageBuildTaskId())
                .build();
    }
}
