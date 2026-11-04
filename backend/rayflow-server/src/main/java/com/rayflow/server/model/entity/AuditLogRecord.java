package com.rayflow.server.model.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@TableName("rf_audit_log_record")
public class AuditLogRecord {
    @TableId(type = IdType.AUTO)
    private Long id;
    private Long tenantId;
    private Long actorId;
    private String actorName;
    private String operation;
    private String resourceType;
    private String resourceId;
    private String resourceName;
    private String parameters;
    private String httpMethod;
    private String requestPath;
    private String clientIp;
    private String userAgent;
    private String outcome;
    private Integer statusCode;
    private String failureReason;
    private LocalDateTime createdAt;
}
