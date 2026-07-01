package com.rayflow.server.model.entity;

import com.baomidou.mybatisplus.annotation.*;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * Flink 集群实体
 */
@Data
@TableName("rf_flink_cluster")
public class FlinkCluster {

    @TableId(type = IdType.AUTO)
    private Long id;

    /** 集群名称 */
    private String clusterName;

    /** 集群类型: standalone / yarn / k8s */
    private String clusterType;

    /** JobManager 地址 */
    private String address;

    /** 集群状态: RUNNING / STOPPED / UNREACHABLE */
    private String status;

    /** Flink 版本 */
    private String flinkVersion;

    /** 描述 */
    private String description;

    /** SQL Gateway 地址 */
    private String gatewayAddress;

    /** SQL Gateway 状态: RUNNING / UNREACHABLE / NOT_CONFIGURED */
    private String gatewayStatus;

    /** 集群作用域: PLATFORM / TENANT */
    private String clusterScope;

    /** 租户 ID */
    private Long tenantId;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createdAt;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updatedAt;

    @TableLogic
    private Integer deleted;
}
