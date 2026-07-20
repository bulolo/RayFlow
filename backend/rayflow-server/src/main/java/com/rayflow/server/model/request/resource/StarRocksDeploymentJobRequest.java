package com.rayflow.server.model.request.resource;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
public class StarRocksDeploymentJobRequest {

    @NotBlank(message = "部署模板名称不能为空")
    @Size(max = 128, message = "部署模板名称不能超过 128 字符")
    private String jobName;

    @Size(max = 64, message = "分组不能超过 64 字符")
    private String groupName;

    private Integer sortOrder = 100;

    @Pattern(regexp = "MATERIALIZED_VIEW|TABLE|VIEW|DDL", message = "对象类型不合法")
    private String objectType = "MATERIALIZED_VIEW";

    @Size(max = 128, message = "目标库不能超过 128 字符")
    private String databaseName = "scm";

    @NotBlank(message = "SQL 脚本不能为空")
    @Size(max = 20000, message = "SQL 脚本不能超过 20000 字符")
    private String sqlContent;

    @Pattern(regexp = "ACTIVE|INACTIVE", message = "模板状态不合法")
    private String status = "ACTIVE";

    private String description;
}
