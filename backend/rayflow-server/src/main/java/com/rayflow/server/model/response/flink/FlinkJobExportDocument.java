package com.rayflow.server.model.response.flink;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class FlinkJobExportDocument {

    @NotNull(message = "schemaVersion 不能为空")
    private Integer schemaVersion;

    @NotBlank(message = "kind 不能为空")
    private String kind;

    private OffsetDateTime exportedAt;

    @Valid
    @NotEmpty(message = "导入文档中没有作业")
    @Size(max = 100, message = "单次最多导入 100 个作业")
    @Builder.Default
    private List<JobDefinition> jobs = new ArrayList<>();

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class JobDefinition {
        @NotBlank(message = "作业名称不能为空")
        @Size(max = 256, message = "作业名称不能超过 256 字符")
        private String jobName;
        private String jobGroup;
        private String jobType;
        private String runtimeMode;
        private String submitType;
        private String executionMode;
        private String content;
        private String mainClass;
        private String args;
        private String flinkConfig;
        private Integer parallelism;
        private String jobManagerMemory;
        private Double jobManagerCpu;
        private String taskManagerMemory;
        private Double taskManagerCpu;
        private Integer taskSlots;
        private String jarUri;
        private String description;
        private String jobTags;
        private String docUrl;
        private String alertRule;
        @Valid
        @NotNull(message = "运行时信息不能为空")
        private RuntimeReference runtime;
        @Valid
        @Builder.Default
        private List<ResourceReference> dependencies = new ArrayList<>();
        @Valid
        private AlertReference alertChannel;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class RuntimeReference {
        @NotBlank(message = "运行时名称不能为空")
        private String name;
        private String clusterType;
        private String deploymentMode;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ResourceReference {
        @NotBlank(message = "依赖资源名称不能为空")
        private String name;
        private String version;
        private String checksum;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class AlertReference {
        @NotBlank(message = "告警渠道名称不能为空")
        private String name;
        private String type;
    }
}
