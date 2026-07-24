package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class DebeziumCdcSourceTableCheckServiceTest {

    private final DebeziumCdcSourceTableCheckService service = new DebeziumCdcSourceTableCheckService(new ObjectMapper());

    @Test
    void rejectsUnsupportedConnectorType() {
        DebeziumCdcSourceTableCheckService.CheckResult result = service.check(
                "io.debezium.connector.mysql.MySqlConnector",
                "{\"table.include.list\":\"dbo.orders\"}");

        assertThat(result.status()).isEqualTo("error");
        assertThat(result.detail().get(0).get("error")).asString().contains("不支持的 connector 类型");
    }

    @Test
    void requiresTableIncludeListForSqlServer() {
        DebeziumCdcSourceTableCheckService.CheckResult result = service.check(
                "io.debezium.connector.sqlserver.SqlServerConnector",
                "{\"database.hostname\":\"sqlserver\"}");

        assertThat(result.status()).isEqualTo("error");
        assertThat(result.detail().get(0).get("error")).isEqualTo("缺少 table.include.list");
    }

    @Test
    void readsNestedKafkaConnectPayloadConfig() {
        DebeziumCdcSourceTableCheckService.CheckResult result = service.check(
                "io.debezium.connector.mysql.MySqlConnector",
                """
                        {
                          "name": "source-sqlserver-wms-demandallocation-cdc-schemas",
                          "config": {
                            "connector.class": "io.debezium.connector.sqlserver.SqlServerConnector",
                            "table.include.list": "wmwhse[0-9]+.DEMANDALLOCATION",
                            "database.hostname": "sqlserver",
                            "database.password": "secret",
                            "database.names": "SCPRD_REPL"
                          }
                        }
                        """);

        assertThat(result.status()).isEqualTo("error");
        assertThat(result.detail().get(0).get("error")).asString().doesNotContain("缺少 table.include.list");
        assertThat(result.detail().get(0).get("error")).isEqualTo("缺少 database.user");
    }
}
