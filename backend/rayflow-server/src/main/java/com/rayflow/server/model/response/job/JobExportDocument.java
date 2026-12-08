package com.rayflow.server.model.response.job;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.rayflow.server.model.enums.JobTypeCompatibility;
import com.fasterxml.jackson.annotation.JsonAnySetter;
import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonInclude;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.NoArgsConstructor;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

abstract class StrictImportNode {
    @JsonIgnore
    private final Set<String> unsupportedFields = new LinkedHashSet<>();

    @JsonAnySetter
    public void captureUnsupportedField(String name, Object value) {
        unsupportedFields.add(name);
    }

    @JsonIgnore
    public Set<String> getUnsupportedFields() {
        return Collections.unmodifiableSet(unsupportedFields);
    }
}

@Data
@EqualsAndHashCode(callSuper = false)
@Builder
@NoArgsConstructor
@AllArgsConstructor
@io.swagger.v3.oas.annotations.media.Schema(name = "JobExportDocument")
public class JobExportDocument extends StrictImportNode {

    @NotNull(message = "schemaVersion 不能为空")
    private Integer schemaVersion;

    @NotBlank(message = "kind 不能为空")
    private String kind;

    @Size(max = 128, message = "来源工作空间名称不能超过 128 字符")
    private String sourceWorkspaceName;

    @Size(max = 64, message = "来源工作空间标识不能超过 64 字符")
    private String sourceWorkspaceSlug;

    @Valid
    @NotEmpty(message = "导入文档中没有作业")
    @Size(max = 100, message = "单次最多导入 100 个作业")
    @Builder.Default
    private List<JobDefinition> jobs = new ArrayList<>();

    @Data
    @EqualsAndHashCode(callSuper = false)
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class JobDefinition extends StrictImportNode {
        @JsonInclude(JsonInclude.Include.NON_NULL)
        private Long id;
        @NotBlank(message = "作业名称不能为空")
        @Size(max = 256, message = "作业名称不能超过 256 字符")
        private String jobName;
        @Size(max = 128, message = "作业目录不能超过 128 字符")
        private String jobGroup;
        @Pattern(regexp = "JAR|SQL|SHELL|DB_SQL|FLINK_UDF", message = "作业类型不合法")
        private String jobType;

        public void setJobType(String jobType) {
            this.jobType = JobTypeCompatibility.normalizeType(jobType);
        }
        @Pattern(regexp = "BATCH|STREAMING", message = "运行模式不合法")
        private String runtimeMode;
        @Pattern(regexp = "REST|SQL_GATEWAY|K8S_APPLICATION|SSH|JDBC", message = "提交方式不合法")
        private String submitType;
        @Pattern(regexp = "standalone|k8s-session|k8s-application|remote-shell|db-sql", message = "执行模式不合法")
        private String executionMode;

        public void setExecutionMode(String executionMode) {
            this.executionMode = JobTypeCompatibility.normalizeExecutionMode(executionMode);
        }
        @JsonAlias("starrocksExecutionMode")
        @JsonProperty("starrocksStatementType")
        private String databaseSqlStatementType;
        @JsonProperty("starrocksResultAssertions")
        private String databaseSqlResultAssertions;
        @JsonProperty("starrocksAssertionLogic")
        private String databaseSqlAssertionLogic;
        private String content;
        private Boolean generateLineage;
        @Size(max = 1024, message = "Shell 工作目录不能超过 1024 字符")
        private String shellWorkingDirectory;
        private String mainClass;
        @Pattern(regexp = "[A-Za-z_][A-Za-z0-9_]*", message = "SQL 函数名只能包含字母、数字和下划线")
        private String udfFunctionName;
        private String args;
        private String flinkConfig;
        @Min(value = 1, message = "并行度不能小于 1")
        @Max(value = 1024, message = "并行度不能超过 1024")
        private Integer parallelism;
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
        @Size(max = 512, message = "JAR URI 不能超过 512 字符")
        private String jarUri;
        @Valid
        private ResourceReference mainJar;
        private String description;
        @Size(max = 512, message = "作业标签不能超过 512 字符")
        private String jobTags;
        @Size(max = 1024, message = "文档链接不能超过 1024 字符")
        private String docUrl;
        private String alertRule;

        @io.swagger.v3.oas.annotations.media.Schema(description = "作业告警 @ 接收人，逗号分隔的渠道用户 ID 或手机号")
        private String alertRecipients;
        @Valid
        private RuntimeReference runtime;
        @Valid
        private ServerReference server;
        @Valid
        private StarRocksReference starRocks;
        @Valid
        @JsonInclude(JsonInclude.Include.NON_NULL)
        private DataSourceReference dataSource;
        @Valid
        @Builder.Default
        private List<ResourceReference> dependencies = new ArrayList<>();
        @Valid
        private AlertReference alertChannel;
    }

    @Data
    @EqualsAndHashCode(callSuper = false)
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class RuntimeReference extends StrictImportNode {
        @NotBlank(message = "运行时名称不能为空")
        private String name;
        private String clusterType;
        private String deploymentMode;
    }

    @Data
    @EqualsAndHashCode(callSuper = false)
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ServerReference extends StrictImportNode {
        @NotBlank(message = "服务器连接名称不能为空")
        private String name;
    }

    @Data
    @EqualsAndHashCode(callSuper = false)
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class StarRocksReference extends StrictImportNode {
        @NotBlank(message = "StarRocks 连接名称不能为空")
        private String name;
    }

    @Data
    @EqualsAndHashCode(callSuper = false)
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class DataSourceReference extends StrictImportNode {
        @NotBlank(message = "数据源名称不能为空")
        private String name;
        @jakarta.validation.constraints.NotNull(message = "数据源类型不能为空")
        private com.rayflow.server.model.enums.DataSourceEngine engine;
    }

    @Data
    @EqualsAndHashCode(callSuper = false)
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ResourceReference extends StrictImportNode {
        @NotBlank(message = "依赖资源名称不能为空")
        private String name;
        private String version;
        private String checksum;
        @Pattern(regexp = "USER_LIB|FLINK_LIB|PLUGIN", message = "JAR 用途不合法")
        private String loadTarget;
    }

    @Data
    @EqualsAndHashCode(callSuper = false)
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class AlertReference extends StrictImportNode {
        @NotBlank(message = "告警渠道名称不能为空")
        private String name;
        private String type;
    }
}
