package com.rayflow.server.model.request.flink;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import lombok.Data;

/**
 * Flink SQL 预览调试请求 DTO
 */
@Data
public class FlinkSqlPreviewRequest {

    @NotNull(message = "运行时不能为空")
    private Long clusterId;

    @NotBlank(message = "SQL 内容不能为空")
    private String sql;

    /** 用作 Flink pipeline.name，控制 Flink UI 中的作业名称 */
    private String jobName;

    /** 当前作业选择的附加 JAR 资源 ID，逗号分隔 */
    private String dependencyRefs;

    /** 预览并行度，独立于正式任务配置 */
    @Min(value = 1, message = "预览并行度必须大于等于 1")
    @Max(value = 1024, message = "预览并行度不能超过 1024")
    private Integer parallelism;

    /** 批处理预览等待超时（秒），未传时使用服务端配置 */
    @Min(value = 1, message = "预览超时必须大于等于 1 秒")
    @Max(value = 1800, message = "预览超时不能超过 1800 秒")
    private Integer timeoutSeconds;

    /** 最大预览条数，默认 50 */
    private Integer limit;

    /** 草稿运行模式: BATCH / STREAMING */
    @Pattern(regexp = "BATCH|STREAMING", message = "运行模式不合法")
    private String runtimeMode = "STREAMING";
}
