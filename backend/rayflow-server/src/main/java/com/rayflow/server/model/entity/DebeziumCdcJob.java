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
@TableName("rf_debezium_cdc_job")
public class DebeziumCdcJob {

    @TableId(type = IdType.AUTO)
    private Long id;

    private String jobName;

    private String connectorClass;

    private String config;

    private String status;

    private String description;

    private String cdcStatus;

    private String cdcDetail;

    private LocalDateTime cdcCheckedAt;

    private Long createdBy;

    private Long updatedBy;

    private Long tenantId;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createdAt;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updatedAt;

    @TableLogic
    private Integer deleted;
}
