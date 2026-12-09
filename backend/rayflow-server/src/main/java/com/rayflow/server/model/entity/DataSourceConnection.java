package com.rayflow.server.model.entity;

import com.baomidou.mybatisplus.annotation.*;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.rayflow.server.model.enums.DataSourceEngine;
import lombok.Data;
import lombok.ToString;

import java.time.LocalDateTime;

@Data
@TableName("rf_data_source")
public class DataSourceConnection {

    @TableId(type = IdType.AUTO)
    private Long id;
    private Long tenantId;
    private String connectionName;
    private DataSourceEngine engine;
    private String address;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private Integer port;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String databaseName;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String namespaceName;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String databaseSqlAllowedOperations;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String username;
    @ToString.Exclude
    @JsonProperty(access = JsonProperty.Access.WRITE_ONLY)
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String password;
    private boolean tls;
    private String status;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String description;
    private String connectionStatus;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private LocalDateTime checkedAt;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createdAt;
    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updatedAt;
    @TableLogic
    private Integer deleted;
}
