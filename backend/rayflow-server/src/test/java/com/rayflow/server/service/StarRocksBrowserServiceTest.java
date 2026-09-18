package com.rayflow.server.service;

import com.rayflow.server.config.properties.RayflowStarRocksProperties;
import com.rayflow.server.model.entity.StarRocksConnection;
import org.junit.jupiter.api.Test;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.Statement;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class StarRocksBrowserServiceTest {

    @Test
    void readsShowPartitionsValuesAsStringsWithoutUnsupportedInformationSchemaFallback() throws Exception {
        StarRocksConnectionService connectionService = mock(StarRocksConnectionService.class);
        StarRocksSqlExecutorService sqlExecutorService = mock(StarRocksSqlExecutorService.class);
        RayflowStarRocksProperties properties = new RayflowStarRocksProperties(
                new RayflowStarRocksProperties.Browser(60_000));
        StarRocksBrowserService service = new StarRocksBrowserService(connectionService, sqlExecutorService, properties);
        StarRocksConnection starRocksConnection = new StarRocksConnection();
        Connection connection = mock(Connection.class);
        Statement statement = mock(Statement.class);
        ResultSet resultSet = mock(ResultSet.class);
        ResultSetMetaData metaData = mock(ResultSetMetaData.class);

        when(connectionService.getRequired(7L)).thenReturn(starRocksConnection);
        when(connectionService.openJdbcConnection(starRocksConnection)).thenReturn(connection);
        when(connection.createStatement()).thenReturn(statement);
        when(statement.executeQuery("SHOW PARTITIONS FROM `default_catalog`.`analytics`.`orders`"))
                .thenReturn(resultSet);
        when(resultSet.getMetaData()).thenReturn(metaData);
        when(metaData.getColumnCount()).thenReturn(2);
        when(metaData.getColumnLabel(1)).thenReturn("PARTITION_NAME");
        when(metaData.getColumnLabel(2)).thenReturn("PARTITION_VALUE");
        when(resultSet.next()).thenReturn(true, false);
        when(resultSet.getString(1)).thenReturn("p20260901");
        when(resultSet.getString(2)).thenReturn("[2026-09-01, 2026-09-02)");

        var response = service.listPartitions(7L, "default_catalog", "analytics", "orders", false);

        assertThat(response.getMessage()).isEqualTo("分区读取完成，返回 1 行");
        assertThat(response.getData()).containsExactly(java.util.Map.of(
                "PARTITION_NAME", "p20260901",
                "PARTITION_VALUE", "[2026-09-01, 2026-09-02)"));
        verify(statement).executeQuery("SHOW PARTITIONS FROM `default_catalog`.`analytics`.`orders`");
    }
}
