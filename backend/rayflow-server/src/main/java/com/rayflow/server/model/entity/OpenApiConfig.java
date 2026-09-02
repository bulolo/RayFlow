package com.rayflow.server.model.entity;

import com.baomidou.mybatisplus.annotation.*;
import lombok.Data;
import java.time.LocalDateTime;

@Data
@TableName("rf_open_api_config")
public class OpenApiConfig {
    @TableId(type = IdType.AUTO) private Long id;
    private Boolean enabled;
    private String keyPrefix;
    private String keyHash;
    private Long tenantId;
    private Long createdBy;
    @TableField(fill = FieldFill.INSERT) private LocalDateTime createdAt;
    @TableField(fill = FieldFill.INSERT_UPDATE) private LocalDateTime updatedAt;
    @TableLogic private Integer deleted;
}
