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
@TableName("rf_starrocks_deployment_job")
public class StarRocksDeploymentJob {

    @TableId(type = IdType.AUTO)
    private Long id;

    private String jobName;

    private String groupName;

    private Integer sortOrder;

    private String objectType;

    private String databaseName;

    private String sqlContent;

    private String status;

    private String description;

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
