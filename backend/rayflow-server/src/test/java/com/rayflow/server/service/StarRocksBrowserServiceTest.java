package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.config.properties.RayflowStarRocksProperties;
import com.rayflow.server.model.entity.StarRocksConnection;
import org.junit.jupiter.api.Test;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.SQLException;
import java.sql.Statement;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class StarRocksBrowserServiceTest {

    @Test
    void detectsStarRocksShowPartitionsNullConversionBugThroughWrappedCause() {
        NullPointerException root = new NullPointerException(
                "Cannot invoke \"Object.toString()\" because \"comparable\" is null");
        BusinessException wrapped = new BusinessException(400, "StarRocks 浏览失败", root);

        assertThat(StarRocksBrowserService.isShowPartitionsNullConversionFailure(wrapped)).isTrue();
        assertThat(StarRocksBrowserService.isShowPartitionsNullConversionFailure(
                new RuntimeException("permission denied"))).isFalse();
    }

    @Test
    void buildsEscapedPartitionsMetaFallbackQuery() {
        assertThat(StarRocksBrowserService.buildPartitionsMetaSql(
                "default_catalog", "sales'db", "orders\\daily"))
                .isEqualTo("SELECT * FROM `default_catalog`.`information_schema`.`partitions_meta`"
                        + " WHERE DB_NAME = 'sales''db' AND TABLE_NAME = 'orders\\\\daily'");
    }

    @Test
    void fallsBackToPartitionsMetaWhenShowPartitionsHitsNullConversionBug() throws Exception {
        StarRocksConnectionService connectionService = mock(StarRocksConnectionService.class);
        StarRocksSqlExecutorService sqlExecutorService = mock(StarRocksSqlExecutorService.class);
        RayflowStarRocksProperties properties = new RayflowStarRocksProperties(
                new RayflowStarRocksProperties.Browser(60_000));
        StarRocksBrowserService service = new StarRocksBrowserService(connectionService, sqlExecutorService, properties);
        StarRocksConnection starRocksConnection = new StarRocksConnection();
        Connection showConnection = mock(Connection.class);
        Connection fallbackConnection = mock(Connection.class);
        Statement showStatement = mock(Statement.class);
        Statement fallbackStatement = mock(Statement.class);
        ResultSet resultSet = mock(ResultSet.class);
        ResultSetMetaData metaData = mock(ResultSetMetaData.class);
        String nullConversionMessage =
                "Cannot invoke \"Object.toString()\" because \"comparable\" is null";
        String fallbackSql = "SELECT * FROM `default_catalog`.`information_schema`.`partitions_meta`"
                + " WHERE DB_NAME = 'analytics' AND TABLE_NAME = 'orders'";

        when(connectionService.getRequired(7L)).thenReturn(starRocksConnection);
        when(connectionService.openJdbcConnection(starRocksConnection))
                .thenReturn(showConnection, fallbackConnection);
        when(showConnection.createStatement()).thenReturn(showStatement);
        when(showStatement.executeQuery("SHOW PARTITIONS FROM `default_catalog`.`analytics`.`orders`"))
                .thenThrow(new SQLException(nullConversionMessage));
        when(fallbackConnection.createStatement()).thenReturn(fallbackStatement);
        when(fallbackStatement.executeQuery(fallbackSql)).thenReturn(resultSet);
        when(resultSet.getMetaData()).thenReturn(metaData);
        when(metaData.getColumnCount()).thenReturn(2);
        when(metaData.getColumnLabel(1)).thenReturn("PARTITION_NAME");
        when(metaData.getColumnLabel(2)).thenReturn("PARTITION_VALUE");
        when(metaData.getColumnTypeName(1)).thenReturn("VARCHAR");
        when(metaData.getColumnTypeName(2)).thenReturn("VARCHAR");
        when(resultSet.next()).thenReturn(true, false);
        when(resultSet.getObject(1)).thenReturn("p20260901");
        when(resultSet.getObject(2)).thenReturn("[2026-09-01, 2026-09-02)");

        var response = service.listPartitions(7L, "default_catalog", "analytics", "orders", false);

        assertThat(response.getMessage()).contains("已使用兼容模式");
        assertThat(response.getData()).containsExactly(java.util.Map.of(
                "PARTITION_NAME", "p20260901",
                "PARTITION_VALUE", "[2026-09-01, 2026-09-02)"));
        verify(showStatement).executeQuery("SHOW PARTITIONS FROM `default_catalog`.`analytics`.`orders`");
        verify(fallbackStatement).executeQuery(fallbackSql);
    }
}
