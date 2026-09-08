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
@TableName("rf_debezium_cdc_job_deployment")
public class DebeziumCdcJobDeployment {

    @TableId(type = IdType.AUTO)
    private Long id;

    private Long jobId;

    private Long connectorId;

    private String remoteName;

    private String deploymentStatus;

    private String remoteState;

    private String lastError;

    private LocalDateTime deployedAt;

    private Long tenantId;
    private Long projectId;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createdAt;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updatedAt;

    @TableLogic
    private Integer deleted;
}
