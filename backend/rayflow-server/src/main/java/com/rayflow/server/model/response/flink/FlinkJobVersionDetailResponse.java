package com.rayflow.server.model.response.flink;

import com.rayflow.server.model.entity.FlinkJobVersion;
import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@Builder
@io.swagger.v3.oas.annotations.media.Schema(name = "JobVersionDetailResponse")
public class FlinkJobVersionDetailResponse {

    private Long id;
    private Long jobId;
    private Integer versionNo;
    private String versionName;
    private String remark;
    private Boolean currentRunning;
    private Long createdBy;
    private String creatorName;
    private LocalDateTime createdAt;
    private FlinkJobResponse snapshot;

    public static FlinkJobVersionDetailResponse from(
            FlinkJobVersion version,
            String creatorName,
            boolean currentRunning,
            FlinkJobResponse snapshot) {
        return FlinkJobVersionDetailResponse.builder()
                .id(version.getId())
                .jobId(version.getJobId())
                .versionNo(version.getVersionNo())
                .versionName(version.getVersionName())
                .remark(version.getRemark())
                .currentRunning(currentRunning)
                .createdBy(version.getCreatedBy())
                .creatorName(creatorName)
                .createdAt(version.getCreatedAt())
                .snapshot(snapshot)
                .build();
    }
}
