package com.rayflow.server.model.entity;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@TableName("rf_audit_log_config")
public class AuditLogConfig {
    @TableId
    private Long tenantId;
    private Boolean enabled;
    private Integer retentionDays;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}
