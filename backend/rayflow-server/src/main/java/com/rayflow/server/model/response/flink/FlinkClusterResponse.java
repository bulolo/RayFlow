package com.rayflow.server.model.response.flink;

import com.rayflow.server.model.entity.FlinkCluster;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@Builder
@Schema(name = "FlinkRuntimeResponse")
public class FlinkClusterResponse {

    public static final String SECRET_MASK = "********";

    private Long id;
    private String clusterName;
    private String clusterType;
    private String deploymentMode;
    private String address;
    private String status;
    private Boolean pendingRestart;
    private String flinkVersion;
    private String description;
    private String gatewayAddress;
    private String gatewayStatus;
    private String namespaceName;
    private String serviceAccount;
    private String image;
    private String imagePullPolicy;
    private String serviceExposureType;
    private Boolean gatewayAutoStart;
    private Double gatewayCpuRequest;
    private Double gatewayCpuLimit;
    private Integer gatewayMemoryRequestMiB;
    private Integer gatewayMemoryLimitMiB;
    private Integer gatewayHeapMiB;
    private String kubeConfigRef;
    private String podTemplate;

    /** Kubernetes 运行时默认 Flink 配置（JSON 对象）。 */
    private String flinkConfig;
    private Integer defaultParallelism;
    private String defaultJobManagerMemory;
    private Double defaultJobManagerCpu;
    private String defaultTaskManagerMemory;
    private Double defaultTaskManagerCpu;
    private Integer defaultTaskSlots;
    @io.swagger.v3.oas.annotations.media.Schema(nullable = true)
    private Integer maxTaskManagers;
    private String checkpointDir;
    private String savepointDir;
    private String jarBaseline;
    private String clusterScope;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    public static FlinkClusterResponse from(FlinkCluster cluster) {
        return from(cluster, cluster.getKubeConfigRef() == null || cluster.getKubeConfigRef().isBlank()
                ? null : SECRET_MASK);
    }

    public static FlinkClusterResponse from(FlinkCluster cluster, String kubeConfigRef) {
        return FlinkClusterResponse.builder()
                .id(cluster.getId())
                .clusterName(cluster.getClusterName())
                .clusterType(cluster.getClusterType())
                .deploymentMode(cluster.getDeploymentMode())
                .address(cluster.getAddress())
                .status(cluster.getStatus())
                .pendingRestart(Boolean.TRUE.equals(cluster.getPendingRestart()))
                .flinkVersion(cluster.getFlinkVersion())
                .description(cluster.getDescription())
                .gatewayAddress(cluster.getGatewayAddress())
                .gatewayStatus(cluster.getGatewayStatus())
                .namespaceName(cluster.getNamespaceName())
                .serviceAccount(cluster.getServiceAccount())
                .image(cluster.getImage())
                .imagePullPolicy(cluster.getImagePullPolicy())
                .serviceExposureType(cluster.getServiceExposureType())
                .gatewayAutoStart(!Boolean.FALSE.equals(cluster.getGatewayAutoStart()))
                .gatewayCpuRequest(cluster.getGatewayCpuRequest())
                .gatewayCpuLimit(cluster.getGatewayCpuLimit())
                .gatewayMemoryRequestMiB(cluster.getGatewayMemoryRequestMiB())
                .gatewayMemoryLimitMiB(cluster.getGatewayMemoryLimitMiB())
                .gatewayHeapMiB(cluster.getGatewayHeapMiB())
                .kubeConfigRef(kubeConfigRef)
                .podTemplate(cluster.getPodTemplate())
                .flinkConfig(cluster.getFlinkConfig())
                .defaultParallelism(cluster.getDefaultParallelism())
                .defaultJobManagerMemory(cluster.getDefaultJobManagerMemory())
                .defaultJobManagerCpu(cluster.getDefaultJobManagerCpu())
                .defaultTaskManagerMemory(cluster.getDefaultTaskManagerMemory())
                .defaultTaskManagerCpu(cluster.getDefaultTaskManagerCpu())
                .defaultTaskSlots(cluster.getDefaultTaskSlots())
                .maxTaskManagers(cluster.getMaxTaskManagers())
                .checkpointDir(cluster.getCheckpointDir())
                .savepointDir(cluster.getSavepointDir())
                .jarBaseline(cluster.getJarBaseline())
                .clusterScope(cluster.getClusterScope())
                .createdAt(cluster.getCreatedAt())
                .updatedAt(cluster.getUpdatedAt())
                .build();
    }
}
