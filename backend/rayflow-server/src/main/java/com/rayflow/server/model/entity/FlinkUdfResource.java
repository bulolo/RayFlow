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
@TableName("rf_flink_udf_resource")
public class FlinkUdfResource {

    @TableId(type = IdType.AUTO)
    private Long id;
    private String udfName;
    private String udfVersion;
    private String className;
    private String functionKind;
    private String sourceCode;
    private String compatibleFlinkVersion;
    private String buildLog;
    private Long jarResourceId;
    private Long tenantId;
    private Boolean systemBuiltIn;
    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createdAt;
    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updatedAt;
    @TableLogic
    private Integer deleted;
}
