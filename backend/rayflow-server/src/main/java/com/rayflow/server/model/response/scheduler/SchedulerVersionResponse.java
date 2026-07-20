package com.rayflow.server.model.response.scheduler;

import com.rayflow.server.model.entity.SchedulerWorkflowVersion;
import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@Builder
public class SchedulerVersionResponse {

    private Long id;
    private Long workflowId;
    private Integer versionNo;
    private String versionName;
    private String snapshotJson;
    private String remark;
    private Long createdBy;
    private String creatorName;
    private LocalDateTime createdAt;

    public static SchedulerVersionResponse from(SchedulerWorkflowVersion version) {
        return from(version, null);
    }

    public static SchedulerVersionResponse from(SchedulerWorkflowVersion version, String creatorName) {
        return SchedulerVersionResponse.builder()
                .id(version.getId())
                .workflowId(version.getWorkflowId())
                .versionNo(version.getVersionNo())
                .versionName(version.getVersionName())
                .snapshotJson(version.getSnapshotJson())
                .remark(version.getRemark())
                .createdBy(version.getCreatedBy())
                .creatorName(creatorName)
                .createdAt(version.getCreatedAt())
                .build();
    }
}
