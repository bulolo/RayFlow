package com.rayflow.server.model.request.resource;

import com.rayflow.server.model.enums.JobTypeCompatibility;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

@io.swagger.v3.oas.annotations.media.Schema(name = "JobTemplateRequest")
@Data
public class JobTemplateRequest {

    @Pattern(regexp = "SQL|SHELL|DB_SQL|FLINK_UDF", message = "模板类型不合法")
    private String jobType;

    public void setJobType(String jobType) {
        this.jobType = JobTypeCompatibility.normalizeType(jobType);
    }

    @NotBlank(message = "模板名称不能为空")
    @Size(max = 128, message = "模板名称不能超过 128 字符")
    private String templateName;

    @NotBlank(message = "模板分类不能为空")
    @Size(max = 64, message = "模板分类不能超过 64 字符")
    private String templateCategory;

    @Size(max = 512, message = "描述不能超过 512 字符")
    private String description;

    @Size(max = 512, message = "标签不能超过 512 字符")
    private String jobTags;

    @NotBlank(message = "模板内容不能为空")
    private String content;

    @Size(max = 256, message = "Java 类全名不能超过 256 字符")
    private String mainClass;

    @Size(max = 128, message = "SQL 函数名不能超过 128 字符")
    private String udfFunctionName;

    private Integer sortOrder = 100;

    @Pattern(regexp = "ACTIVE|INACTIVE", message = "模板状态不合法")
    private String status = "ACTIVE";
}
