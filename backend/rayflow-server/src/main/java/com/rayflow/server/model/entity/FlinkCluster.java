package com.rayflow.server.model.entity;

import com.baomidou.mybatisplus.annotation.*;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * Flink 运行时实体
 */
@Data
@TableName("rf_flink_cluster")
public class FlinkCluster {

    @TableId(type = IdType.AUTO)
    private Long id;

    /** 运行时名称 */
    private String clusterName;

    /** 运行时类型: standalone / kubernetes */
    private String clusterType;

    /** 部署模式: session / application */
    private String deploymentMode;

    /** JobManager 地址 */
    private String address;

    /** 运行时状态: RUNNING / STOPPED / UNREACHABLE */
    private String status;

    /** K8s Session saved resource/deployment configuration awaits a stop and start. */
    private Boolean pendingRestart;
    /** K8s location/credential used by the current Session while desired settings await restart. */
    private String pendingRestartNamespaceName;
    private String pendingRestartKubeConfigRef;

    /** Flink 版本 */
    private String flinkVersion;

    /** 描述 */
    private String description;

    /** SQL Gateway 地址 */
    private String gatewayAddress;

    /** SQL Gateway 状态: RUNNING / UNREACHABLE / NOT_CONFIGURED */
    private String gatewayStatus;

    /** K8s namespace */
    private String namespaceName;

    /** K8s serviceAccount */
    private String serviceAccount;

    /** Flink runtime 镜像 */
    private String image;

    /** 镜像拉取策略 */
    private String imagePullPolicy;

    /** K8s 服务对外类型: CLUSTER_IP / NODE_PORT / LOAD_BALANCER */
    private String serviceExposureType;

    /** Whether a newly started K8s Session also deploys SQL Gateway. Null preserves legacy defaults. */
    private Boolean gatewayAutoStart;
    private Double gatewayCpuRequest;
    private Double gatewayCpuLimit;
    private Integer gatewayMemoryRequestMiB;
    private Integer gatewayMemoryLimitMiB;
    private Integer gatewayHeapMiB;

    /** K8s 凭证引用 */
    private String kubeConfigRef;

    /** Kubernetes Pod Template YAML */
    private String podTemplate;

    /** Kubernetes 运行时默认 Flink 配置（JSON 对象）。 */
    private String flinkConfig;

    /** 默认并行度 */
    private Integer defaultParallelism;

    /** 默认 JobManager 内存 */
    private String defaultJobManagerMemory;

    /** 默认 JobManager CPU */
    private Double defaultJobManagerCpu;

    /** 默认 TaskManager 内存 */
    private String defaultTaskManagerMemory;

    /** 默认 TaskManager CPU */
    private Double defaultTaskManagerCpu;

    /** 默认 TaskManager Slot 数 */
    private Integer defaultTaskSlots;
    /** K8s Session 最大 TM 数量；null 表示不限制。 */
    private Integer maxTaskManagers;
    @com.baomidou.mybatisplus.annotation.TableField(exist = false)
    private boolean maxTaskManagersSpecified;

    /** 默认 checkpoint 路径 */
    private String checkpointDir;

    /** 默认 savepoint 路径 */
    private String savepointDir;

    /** Standalone 依赖处理方式: UNKNOWN / RUNTIME_MANAGED */
    private String jarBaseline;

    /** 集群作用域: PLATFORM / TENANT */
    private String clusterScope;

    /** 租户 ID */
    private Long tenantId;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createdAt;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updatedAt;

    @TableLogic
    private Integer deleted;
}
