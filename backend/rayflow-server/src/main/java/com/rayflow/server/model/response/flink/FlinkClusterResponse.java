package com.rayflow.server.model.response.flink;

import com.rayflow.server.model.entity.FlinkCluster;
import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@Builder
public class FlinkClusterResponse {

    private Long id;
    private String clusterName;
    private String clusterType;
    private String address;
    private String status;
    private String flinkVersion;
    private String description;
    private String gatewayAddress;
    private String gatewayStatus;
    private String clusterScope;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    public static FlinkClusterResponse from(FlinkCluster cluster) {
        return FlinkClusterResponse.builder()
                .id(cluster.getId())
                .clusterName(cluster.getClusterName())
                .clusterType(cluster.getClusterType())
                .address(cluster.getAddress())
                .status(cluster.getStatus())
                .flinkVersion(cluster.getFlinkVersion())
                .description(cluster.getDescription())
                .gatewayAddress(cluster.getGatewayAddress())
                .gatewayStatus(cluster.getGatewayStatus())
                .clusterScope(cluster.getClusterScope())
                .createdAt(cluster.getCreatedAt())
                .updatedAt(cluster.getUpdatedAt())
                .build();
    }
}
