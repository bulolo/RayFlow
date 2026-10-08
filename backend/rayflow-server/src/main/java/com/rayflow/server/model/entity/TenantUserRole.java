package com.rayflow.server.model.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@TableName("rf_tenant_user_role")
public class TenantUserRole {

    private Long tenantId;
    private Long userId;
    private Long roleId;
    private LocalDateTime createdAt;
}
