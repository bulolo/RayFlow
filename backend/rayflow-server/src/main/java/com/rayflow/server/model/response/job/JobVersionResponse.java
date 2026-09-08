package com.rayflow.server.model.response.job;

import com.rayflow.server.model.entity.JobVersion;
import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@Builder
@io.swagger.v3.oas.annotations.media.Schema(name = "JobVersionResponse")
public class JobVersionResponse {

    private Long id;
    private Long jobId;
    private Integer versionNo;
    private String versionName;
    private String remark;
    private String imageUri;
    private String imageDigest;
    private String imagePublishStatus;
    private String imagePublishLog;
    private String imageBuildTaskId;
    private Boolean currentRunning;
    private Long createdBy;
    private String creatorName;
    private LocalDateTime createdAt;

    public static JobVersionResponse from(JobVersion version) {
        return from(version, null);
    }

    public static JobVersionResponse from(JobVersion version, String creatorName) {
        return from(version, creatorName, false);
    }

    public static JobVersionResponse from(JobVersion version, String creatorName, boolean currentRunning) {
        return JobVersionResponse.builder()
                .id(version.getId())
                .jobId(version.getJobId())
                .versionNo(version.getVersionNo())
                .versionName(version.getVersionName())
                .remark(version.getRemark())
                .imageUri(version.getImageUri())
                .imageDigest(version.getImageDigest())
                .imagePublishStatus(version.getImagePublishStatus())
                .imagePublishLog(version.getImagePublishLog())
                .imageBuildTaskId(version.getImageBuildTaskId())
                .currentRunning(currentRunning)
                .createdBy(version.getCreatedBy())
                .creatorName(creatorName)
                .createdAt(version.getCreatedAt())
                .build();
    }
}
