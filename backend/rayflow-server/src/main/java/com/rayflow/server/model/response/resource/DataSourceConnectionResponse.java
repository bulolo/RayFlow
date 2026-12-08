package com.rayflow.server.model.response.resource;

import com.rayflow.server.model.entity.DataSourceConnection;
import com.rayflow.server.model.entity.StarRocksConnection;
import com.rayflow.server.model.enums.DataSourceEngine;

import java.time.LocalDateTime;

public record DataSourceConnectionResponse(
        Long id, String connectionName, DataSourceEngine engine,
        String address, Integer port, String databaseName, String namespaceName,
        String username, boolean passwordConfigured, boolean tls, String status,
        String description, String connectionStatus, LocalDateTime checkedAt
) {
    public static DataSourceConnectionResponse from(DataSourceConnection source) {
        return new DataSourceConnectionResponse(source.getId(), source.getConnectionName(),
                source.getEngine(), source.getAddress(), source.getPort(),
                source.getDatabaseName(), source.getNamespaceName(), source.getUsername(), source.getPassword() != null,
                source.isTls(), source.getStatus(), source.getDescription(), source.getConnectionStatus(), source.getCheckedAt());
    }

    public static DataSourceConnectionResponse from(StarRocksConnection source) {
        return new DataSourceConnectionResponse(source.getId(), source.getConnectionName(), DataSourceEngine.STARROCKS,
                source.getFeAddress(), source.getQueryPort(), source.getDefaultDatabase(), null,
                source.getUsername(), source.getPassword() != null, false, source.getStatus(), source.getDescription(),
                source.getConnectionStatus(), source.getCheckedAt());
    }
}
