package com.rayflow.server.model.response.resource;

import com.rayflow.server.model.entity.KafkaCluster;
import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@Builder
public class KafkaClusterResponse {

    private Long id;
    private String clusterName;
    private String bootstrapServers;
    private String securityProtocol;
    private String saslMechanism;
    private String username;
    private String connectionStatus;
    private String status;
    private String description;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    public static KafkaClusterResponse from(KafkaCluster cluster) {
        return KafkaClusterResponse.builder()
                .id(cluster.getId())
                .clusterName(cluster.getClusterName())
                .bootstrapServers(cluster.getBootstrapServers())
                .securityProtocol(cluster.getSecurityProtocol())
                .saslMechanism(cluster.getSaslMechanism())
                .username(cluster.getUsername())
                .connectionStatus(cluster.getConnectionStatus())
                .status(cluster.getStatus())
                .description(cluster.getDescription())
                .createdAt(cluster.getCreatedAt())
                .updatedAt(cluster.getUpdatedAt())
                .build();
    }
}
