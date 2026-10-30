package com.rayflow.server.model.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

@Data
@TableName("rf_job_lineage")
public class JobLineage {
    @TableId(type = IdType.AUTO)
    private Long id;
    private Long tenantId;
    private Long jobId;
    private String runtimeModeSnapshot;
    private String sourceTable;
    private String sourceType;
    private String targetTable;
    private Integer statementIndex;
}
