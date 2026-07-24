package com.rayflow.server.model.response.resource;

import com.rayflow.server.model.entity.DebeziumConnector;
import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@Builder
public class DebeziumConnectorResponse {

    private Long id;
    private String connectorName;
    private String connectUrl;
    private String offsetStorageTopic;
    private String connectionStatus;
    private String status;
    private String description;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    public static DebeziumConnectorResponse from(DebeziumConnector connector) {
        return DebeziumConnectorResponse.builder()
                .id(connector.getId())
                .connectorName(connector.getConnectorName())
                .connectUrl(connector.getConnectUrl())
                .offsetStorageTopic(connector.getOffsetStorageTopic())
                .connectionStatus(connector.getConnectionStatus())
                .status(connector.getStatus())
                .description(connector.getDescription())
                .createdAt(connector.getCreatedAt())
                .updatedAt(connector.getUpdatedAt())
                .build();
    }
}
