package com.rayflow.server.model.request.flink;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

/**
 * Flink cluster create/update request.
 */
@Data
@Schema(name = "FlinkRuntimeRequest")
public class FlinkClusterRequest {

    @NotBlank(message = "运行时名称不能为空")
    @Size(max = 128, message = "运行时名称不能超过 128 字符")
    private String clusterName;

    @NotBlank(message = "运行时类型不能为空")
    @Pattern(regexp = "standalone|kubernetes", message = "运行时类型不合法")
    private String clusterType;

    @Pattern(regexp = "session|application", message = "部署模式不合法")
    // Omitted mode keeps the legacy defaults: Standalone Session / Kubernetes Application.
    private String deploymentMode;

    @Size(max = 256, message = "JobManager 地址不能超过 256 字符")
    @Pattern(regexp = "https?://[^\\s]+", message = "JobManager 地址必须是 http(s) URL")
    private String address;

    @Size(max = 256, message = "SQL Gateway 地址不能超过 256 字符")
    @Pattern(regexp = "https?://[^\\s]+", message = "SQL Gateway 地址必须是 http(s) URL")
    private String gatewayAddress;

    @Pattern(regexp = "RUNNING|STOPPED|UNREACHABLE", message = "运行时状态不合法")
    private String status;

    @Size(max = 32, message = "Flink 版本不能超过 32 字符")
    private String flinkVersion;

    @Size(max = 128, message = "Kubernetes namespace 不能超过 128 字符")
    private String namespaceName;

    @Size(max = 128, message = "Kubernetes serviceAccount 不能超过 128 字符")
    private String serviceAccount;

    @Size(max = 256, message = "镜像地址不能超过 256 字符")
    private String image;

    @Pattern(regexp = "IfNotPresent|Always|Never", message = "镜像拉取策略不合法")
    private String imagePullPolicy;

    @Pattern(regexp = "CLUSTER_IP|NODE_PORT|LOAD_BALANCER", message = "Kubernetes 服务对外类型不合法")
    private String serviceExposureType;

    @Schema(description = "随 K8s Session 启动 SQL Gateway；省略时创建默认启用，更新保留原值")
    private Boolean gatewayAutoStart;
    private Double gatewayCpuRequest;
    private Double gatewayCpuLimit;
    private Integer gatewayMemoryRequestMiB;
    private Integer gatewayMemoryLimitMiB;
    private Integer gatewayHeapMiB;

    private String kubeConfigRef;

    private String podTemplate;

    /** Kubernetes 运行时默认 Flink 配置（JSON 对象）。 */
    @Size(max = 65536, message = "高级 Flink 配置不能超过 65536 字符")
    private String flinkConfig;

    @Min(value = 1, message = "默认并行度不能小于 1")
    @Max(value = 1024, message = "默认并行度不能超过 1024")
    private Integer defaultParallelism;

    @Size(max = 64, message = "JobManager 内存不能超过 64 字符")
    private String defaultJobManagerMemory;

    @DecimalMin(value = "0.001", message = "JobManager CPU 必须大于 0")
    @DecimalMax(value = "1024", message = "JobManager CPU 不能超过 1024")
    private Double defaultJobManagerCpu;

    @Size(max = 64, message = "TaskManager 内存不能超过 64 字符")
    private String defaultTaskManagerMemory;

    @DecimalMin(value = "0.001", message = "TaskManager CPU 必须大于 0")
    @DecimalMax(value = "1024", message = "TaskManager CPU 不能超过 1024")
    private Double defaultTaskManagerCpu;

    @Min(value = 1, message = "Task Slot 不能小于 1")
    @Max(value = 1024, message = "Task Slot 不能超过 1024")
    private Integer defaultTaskSlots;

    @Min(value = 1, message = "最大 TaskManager 数量不能小于 1")
    @Max(value = 1024, message = "最大 TaskManager 数量不能超过 1024")
    @io.swagger.v3.oas.annotations.media.Schema(nullable = true, description = "K8s Session 最大 TaskManager 数量；为空不限制")
    private Integer maxTaskManagers;

    @com.fasterxml.jackson.annotation.JsonIgnore
    @io.swagger.v3.oas.annotations.media.Schema(hidden = true)
    private boolean maxTaskManagersSpecified;

    public void setMaxTaskManagers(Integer value) {
        maxTaskManagers = value;
        maxTaskManagersSpecified = true;
    }

    @Size(max = 512, message = "Checkpoint 路径不能超过 512 字符")
    private String checkpointDir;

    @Size(max = 512, message = "Savepoint 路径不能超过 512 字符")
    private String savepointDir;

    @Pattern(regexp = "UNKNOWN|RUNTIME_MANAGED", message = "Standalone 依赖处理方式不合法")
    private String jarBaseline = "UNKNOWN";

    private String description;
}
