package com.rayflow.server.model.response.flink;

import com.rayflow.server.model.entity.StreamParkMigrationSource;
import lombok.Builder;
import lombok.Data;

@Data
@Builder
public class StreamParkMigrationSourceResponse {
    private Long id;
    private String host;
    private Integer port;
    private String databaseName;
    private String username;
    private boolean passwordConfigured;

    public static StreamParkMigrationSourceResponse from(StreamParkMigrationSource source) {
        return source == null ? null : builder()
                .id(source.getId())
                .host(source.getHost())
                .port(source.getPort())
                .databaseName(source.getDatabaseName())
                .username(source.getUsername())
                .passwordConfigured(source.getEncryptedPassword() != null)
                .build();
    }
}
