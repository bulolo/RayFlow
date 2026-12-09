package com.rayflow.server.model.response.resource;

import com.rayflow.server.model.entity.DataSourceConnection;
import com.rayflow.server.model.entity.StarRocksConnection;
import com.rayflow.server.model.enums.DataSourceEngine;

import java.time.LocalDateTime;
import java.util.List;

public record DataSourceConnectionResponse(
        Long id, String connectionName, DataSourceEngine engine,
        String address, Integer port, String databaseName, String namespaceName,
        String username, boolean passwordConfigured, boolean tls, String status,
        String description, String connectionStatus, LocalDateTime checkedAt,
        List<String> databaseSqlAllowedOperations
) {
    public static DataSourceConnectionResponse from(DataSourceConnection source) {
        return new DataSourceConnectionResponse(source.getId(), source.getConnectionName(),
                source.getEngine(), source.getAddress(), source.getPort(),
                source.getDatabaseName(), source.getNamespaceName(), source.getUsername(), source.getPassword() != null,
                source.isTls(), source.getStatus(), source.getDescription(), source.getConnectionStatus(), source.getCheckedAt(),
                parseOperations(source.getDatabaseSqlAllowedOperations()));
    }

    public static DataSourceConnectionResponse from(StarRocksConnection source) {
        return new DataSourceConnectionResponse(source.getId(), source.getConnectionName(), DataSourceEngine.STARROCKS,
                source.getFeAddress(), source.getQueryPort(), source.getDefaultDatabase(), null,
                source.getUsername(), source.getPassword() != null, false, source.getStatus(), source.getDescription(),
                source.getConnectionStatus(), source.getCheckedAt(), source.getDatabaseSqlAllowedOperations() == null || source.getDatabaseSqlAllowedOperations().isBlank()
                        ? List.of() : List.of(source.getDatabaseSqlAllowedOperations().split(",")));
    }

    private static List<String> parseOperations(String raw) {
        return raw == null || raw.isBlank() ? List.of() : List.of(raw.split(","));
    }
}
