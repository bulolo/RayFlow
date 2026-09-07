package com.rayflow.server.model.response.resource;

import com.rayflow.server.model.entity.ServerConnection;
import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@Builder
public class ServerConnectionResponse {
    private Long id;
    private String connectionName;
    private String host;
    private Integer port;
    private String username;
    private String authType;
    private Boolean passwordConfigured;
    private Boolean privateKeyConfigured;
    private Boolean passphraseConfigured;
    private String knownHosts;
    private String description;
    private String connectionStatus;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    public static ServerConnectionResponse from(ServerConnection connection) {
        return ServerConnectionResponse.builder()
                .id(connection.getId())
                .connectionName(connection.getConnectionName())
                .host(connection.getHost())
                .port(connection.getPort())
                .username(connection.getUsername())
                .authType(connection.getAuthType())
                .passwordConfigured(hasText(connection.getEncryptedPassword()))
                .privateKeyConfigured(hasText(connection.getEncryptedPrivateKey()))
                .passphraseConfigured(hasText(connection.getEncryptedPassphrase()))
                .knownHosts(connection.getKnownHosts())
                .description(connection.getDescription())
                .connectionStatus(connection.getConnectionStatus())
                .createdAt(connection.getCreatedAt())
                .updatedAt(connection.getUpdatedAt())
                .build();
    }

    private static boolean hasText(String value) {
        return value != null && !value.isBlank();
    }
}
