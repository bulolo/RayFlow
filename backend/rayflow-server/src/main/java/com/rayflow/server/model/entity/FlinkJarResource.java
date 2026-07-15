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
@TableName("rf_flink_jar_resource")
public class FlinkJarResource {

    @TableId(type = IdType.AUTO)
    private Long id;

    private String resourceName;

    private String resourceVersion;

    private String compatibleFlinkVersion;

    private String storageUri;

    private String checksum;

    private String status;

    /** K8s Application 镜像目录: USER_LIB / FLINK_LIB / PLUGIN */
    private String loadTarget;

    /** loadTarget=PLUGIN 时使用的插件子目录 */
    private String pluginDirectory;

    /** 资源作用域: PLATFORM / TENANT */
    private String resourceScope;

    private Long tenantId;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createdAt;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updatedAt;

    @TableLogic
    private Integer deleted;
}
