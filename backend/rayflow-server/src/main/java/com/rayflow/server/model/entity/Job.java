package com.rayflow.server.model.entity;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.baomidou.mybatisplus.annotation.*;
import com.rayflow.server.model.response.job.JobWorkflowReference;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 通用作业定义实体，统一承载 Flink、Shell 和 DB SQL 作业。
 */
@Data
@TableName("rf_job")
public class Job {

    @TableId(type = IdType.AUTO)
    private Long id;

    /** 作业名称 */
    private String jobName;

    /** 作业目录/分组 */
    private String jobGroup;

    /** 作业类型: JAR / SQL / SHELL / DB_SQL / FLINK_UDF */
    @TableField("job_type")
    private String jobType;

    /** Flink 运行模式: BATCH / STREAMING；Shell 作业为空 */
    private String runtimeMode;

    /** 提交方式或执行器: REST / SQL_GATEWAY / K8S_APPLICATION / SSH / JDBC */
    private String submitType;

    /** 执行模式: standalone / k8s-session / k8s-application / remote-shell / db-sql */
    private String executionMode;

    /** Flink 运行时 ID */
    private Long clusterId;

    /** Shell 作业目标服务器连接 ID */
    private Long serverConnectionId;

    /** StarRocks 专用连接 ID */
    private Long starrocksConnectionId;

    private Long dataSourceConnectionId;

    /** DB SQL 语句类型: QUERY / COMMAND / PROCEDURE */
    @JsonProperty("starrocksStatementType")
    @TableField("starrocks_statement_type")
    private String databaseSqlStatementType;

    /** DB SQL 结果断言 JSON */
    @JsonProperty("starrocksResultAssertions")
    @TableField("starrocks_result_assertions")
    private String databaseSqlResultAssertions;

    /** DB SQL 断言逻辑: AND / OR */
    @JsonProperty("starrocksAssertionLogic")
    @TableField("starrocks_assertion_logic")
    private String databaseSqlAssertionLogic;

    /** 告警通知渠道 ID */
    private Long alertChannelId;

    /** 告警触发策略（以逗号分隔，如 FAILED,CANCELED,FINISHED） */
    private String alertRule = "FAILED";

    private String alertRecipients = "";

    /** 作业标签（以逗号分隔） */
    private String jobTags;

    /** Flink Job ID (运行后分配) */
    private String flinkJobId;

    /** K8s Application 对应的 FlinkDeployment 名称 */
    private String k8sDeploymentName;

    /** 当前执行的 K8s Operator 状态摘要，仅用于列表展示 */
    @TableField(exist = false)
    private String k8sRuntimeStatus;

    /** 作业状态: CREATED / SUBMITTING / RUNNING / FINISHED / FAILED / CANCELED / SUSPENDED */
    private String status;

    /** 发布状态: UNPUBLISHED / OUTDATED / PUBLISHED */
    private String publishStatus;

    /** SQL、Shell 内容；JAR 作业保留兼容用途 */
    private String content;

    /** Whether SQL lineage should be generated for this job. */
    @TableField("generate_lineage")
    private Boolean generateLineage = true;

    /** Shell 作业远端工作目录 */
    private String shellWorkingDirectory;

    /** JAR 入口类 */
    private String mainClass;

    @TableField("udf_function_name")
    private String udfFunctionName;

    /** 启动参数 (JSON) */
    private String args;

    /** Flink 配置 (JSON) */
    private String flinkConfig;

    /** 并行度 */
    private Integer parallelism;

    /** K8s Application JobManager 内存覆盖 */
    private String jobManagerMemory;

    /** K8s Application JobManager CPU 覆盖 */
    private Double jobManagerCpu;

    /** K8s Application TaskManager 内存覆盖 */
    private String taskManagerMemory;

    /** K8s Application TaskManager CPU 覆盖 */
    private Double taskManagerCpu;

    /** K8s Application TaskManager Slot 数覆盖 */
    private Integer taskSlots;

    /** 最后 Savepoint 路径 */
    private String savepointPath;

    /** K8s Application 作业镜像 */
    private String applicationImage;

    /** K8s Application JAR URI */
    private String jarUri;

    /** 依赖资源引用 */
    private String dependencyRefs;

    /** 描述 */
    private String description;

    /** 文档链接 */
    private String docUrl;

    /** 租户 ID */
    private Long tenantId;

    /** 当前运行执行记录 ID */
    private Long currentExecutionId;

    /** 创建人 */
    private Long createdBy;

    /** 最近保存人 */
    private Long updatedBy;

    /** 创建人显示名称（列表查询时填充，不写入数据库） */
    @TableField(exist = false)
    private String creatorName;

    /** 最近保存人显示名称（查询时填充，不写入数据库） */
    @TableField(exist = false)
    private String updaterName;

    /** 最新发布版本名（列表查询时填充，不写入数据库） */
    @TableField(exist = false)
    private String latestVersionName;

    /** 当前运行实例的发布版本名；为空表示当前运行的是草稿 */
    @TableField(exist = false)
    private String currentRunningVersionName;

    /** 最新发布版本镜像 URI（列表查询时填充，不写入数据库） */
    @TableField(exist = false)
    private String latestVersionImageUri;

    /** 最新发布版本镜像构建状态（列表查询时填充，不写入数据库） */
    @TableField(exist = false)
    private String latestVersionImagePublishStatus;

    /** 最新发布版本镜像构建任务 ID（列表查询时填充，不写入数据库） */
    @TableField(exist = false)
    private String latestVersionImageBuildTaskId;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createdAt;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updatedAt;

    @com.baomidou.mybatisplus.annotation.TableField(exist = false)
    private LocalDateTime lastRunTime;

    @TableField(exist = false)
    private Long lastRunBy;

    @TableField(exist = false)
    private String lastRunName;

    @TableField(exist = false)
    private List<String> schedulerWorkflowNames;

    @TableField(exist = false)
    private List<JobWorkflowReference> schedulerWorkflowReferences;

    @TableField(exist = false)
    private List<String> lineageSources;

    @TableField(exist = false)
    private List<String> lineageTargets;

    @TableLogic
    private Integer deleted;
}
