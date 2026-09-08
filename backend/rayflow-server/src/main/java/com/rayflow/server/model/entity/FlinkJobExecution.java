package com.rayflow.server.model.entity;

import com.baomidou.mybatisplus.annotation.FieldFill;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableLogic;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@TableName("rf_job_execution")
public class FlinkJobExecution {

    @TableId(type = IdType.AUTO)
    private Long id;

    private Long jobId;
    private Long versionId;
    private String versionName;
    private String flinkJobId;
    private String k8sDeploymentName;
    private String status;
    private String submitPayload;
    private String errorLog;
    private Long runtimeClusterId;
    private String operatorStatusSnapshot;
    private String cleanupStatus;
    private LocalDateTime cleanupAfter;
    private Integer cleanupAttempts;
    private LocalDateTime cleanupClaimedAt;
    private LocalDateTime cleanupCompletedAt;
    private String cleanupError;
    private LocalDateTime startTime;
    private LocalDateTime endTime;
    private Long duration;
    private Long tenantId;
    private Long projectId;
    private Long createdBy;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createdAt;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updatedAt;

    @TableLogic
    private Integer deleted;
}
