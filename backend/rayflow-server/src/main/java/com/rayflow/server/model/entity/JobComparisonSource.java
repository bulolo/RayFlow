package com.rayflow.server.model.entity;

import com.baomidou.mybatisplus.annotation.*;
import lombok.Data;
import java.time.LocalDateTime;

@Data
// Published table name: Java naming cleanup must not require a database rename.
@TableName("rf_flink_job_comparison_source")
public class JobComparisonSource {
    @TableId(type = IdType.AUTO) private Long id;
    private String sourceName;
    private String baseUrl;
    private String workspaceName;
    private String workspaceSlug;
    private String encryptedApiKey;
    private Long tenantId;
    private Long createdBy;
    @TableField(fill = FieldFill.INSERT) private LocalDateTime createdAt;
    @TableField(fill = FieldFill.INSERT_UPDATE) private LocalDateTime updatedAt;
    @TableLogic private Integer deleted;
}
