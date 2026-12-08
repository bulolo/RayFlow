package com.rayflow.server.model.request.job;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.rayflow.server.model.enums.JobTypeCompatibility;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

/**
 * Flink job create/update request.
 */
@Data
@io.swagger.v3.oas.annotations.media.Schema(name = "JobRequest")
public class JobRequest {
    /** Additional validation for manual job creation; existing drafts remain editable. */
    public interface Create extends jakarta.validation.groups.Default {}

    @NotBlank(message = "作业名称不能为空")
    @Size(max = 256, message = "作业名称不能超过 256 字符")
    @Pattern(regexp = "^[^_]*$", message = "作业名称不能包含下划线 _，请改用短横线，例如 my-text-transform")
    private String jobName;

    @Size(max = 128, message = "作业目录不能超过 128 字符")
    private String jobGroup;

    @Pattern(regexp = "JAR|SQL|SHELL|DB_SQL|FLINK_UDF", message = "作业类型不合法")
    private String jobType = "JAR";

    public void setJobType(String jobType) {
        this.jobType = JobTypeCompatibility.normalizeType(jobType);
    }

    @Pattern(regexp = "BATCH|STREAMING", message = "运行模式不合法")
    private String runtimeMode = "STREAMING";

    @Pattern(regexp = "REST|SQL_GATEWAY|K8S_APPLICATION|SSH|JDBC", message = "提交方式不合法")
    private String submitType = "REST";

    @Pattern(regexp = "standalone|k8s-session|k8s-application|remote-shell|db-sql", message = "执行模式不合法")
    private String executionMode = "standalone";

    public void setExecutionMode(String executionMode) {
        this.executionMode = JobTypeCompatibility.normalizeExecutionMode(executionMode);
    }

    private Long clusterId;

    private Long serverConnectionId;

    private Long starrocksConnectionId;
    private Long dataSourceConnectionId;
    @JsonProperty("starrocksStatementType")
    private String databaseSqlStatementType;
    @JsonProperty("starrocksResultAssertions")
    private String databaseSqlResultAssertions;
    @JsonProperty("starrocksAssertionLogic")
    private String databaseSqlAssertionLogic;

    private String content;

    private Boolean generateLineage = true;

    @Size(max = 1024, message = "Shell 工作目录不能超过 1024 字符")
    private String shellWorkingDirectory;

    private String mainClass;

    @Size(max = 128, message = "SQL 函数名不能超过 128 字符")
    // Conditional syntax validation belongs in JobDefinitionPolicy: non-UDF jobs
    // carry this optional form field as an empty string, while UDF jobs require it.
    private String udfFunctionName;

    private String args;

    private String flinkConfig;

    @Min(value = 1, message = "并行度不能小于 1")
    @Max(value = 1024, message = "并行度不能超过 1024")
    private Integer parallelism = 1;

    @Size(max = 64, message = "JobManager 内存不能超过 64 字符")
    private String jobManagerMemory;

    @DecimalMin(value = "0.001", message = "JobManager CPU 必须大于 0")
    @DecimalMax(value = "1024", message = "JobManager CPU 不能超过 1024")
    private Double jobManagerCpu;

    @Size(max = 64, message = "TaskManager 内存不能超过 64 字符")
    private String taskManagerMemory;

    @DecimalMin(value = "0.001", message = "TaskManager CPU 必须大于 0")
    @DecimalMax(value = "1024", message = "TaskManager CPU 不能超过 1024")
    private Double taskManagerCpu;

    @Min(value = 1, message = "Task Slot 不能小于 1")
    @Max(value = 1024, message = "Task Slot 不能超过 1024")
    private Integer taskSlots;

    @NotBlank(message = "作业描述不能为空", groups = Create.class)
    private String description;

    @Size(max = 512, message = "作业标签不能超过 512 字符")
    @NotBlank(message = "作业标签不能为空", groups = Create.class)
    @Pattern(regexp = ".*[^\\s,，].*", message = "请至少填写一个有效标签", groups = Create.class,
            flags = Pattern.Flag.DOTALL)
    private String jobTags;

    @Size(max = 1024, message = "文档链接不能超过 1024 字符")
    private String docUrl;

    private String savepointPath;

    @Size(max = 256, message = "作业镜像不能超过 256 字符")
    private String applicationImage;

    @Size(max = 512, message = "JAR URI 不能超过 512 字符")
    private String jarUri;

    private String dependencyRefs;

    private Long alertChannelId;

    private String alertRule = "FAILED";

    @Size(max = 2048, message = "@ 谁不能超过 2048 字符")
    @io.swagger.v3.oas.annotations.media.Schema(description = "作业告警 @ 接收人，逗号分隔的渠道用户 ID 或手机号")
    private String alertRecipients;
}
