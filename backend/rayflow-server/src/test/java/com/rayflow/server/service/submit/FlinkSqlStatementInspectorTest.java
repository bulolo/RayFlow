package com.rayflow.server.service.submit;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class FlinkSqlStatementInspectorTest {

    @Test
    void extractsNormalizedSetOptionKeys() {
        assertThat(FlinkSqlStatementInspector.setOptionKey(
                "SET 'EXECUTION.RUNTIME-MODE' = 'batch'")).isEqualTo("execution.runtime-mode");
        assertThat(FlinkSqlStatementInspector.setOptionKey(
                "SET `parallelism.default` = '4'")).isEqualTo("parallelism.default");
        assertThat(FlinkSqlStatementInspector.setOptionKey("SELECT 1")).isNull();
    }

    @Test
    void shouldExtractStatementType() {
        assertThat(FlinkSqlStatementInspector.statementType(null)).isEqualTo("EMPTY");
        assertThat(FlinkSqlStatementInspector.statementType("   ")).isEqualTo("EMPTY");
        assertThat(FlinkSqlStatementInspector.statementType("select * from t")).isEqualTo("SELECT");
        assertThat(FlinkSqlStatementInspector.statementType("\nINSERT INTO sink SELECT * FROM source")).isEqualTo("INSERT");
    }

    @Test
    void shouldHandleBlankSqlAsNoStatements() {
        assertThat(FlinkSqlStatementInspector.splitStatements(null)).isEmpty();
        assertThat(FlinkSqlStatementInspector.splitStatements("   ")).isEmpty();
    }

    @Test
    void shouldAnalyzeCleanedStatementsWithSharedTypeDetection() {
        String sql = """
                -- ignored comment
                CREATE TABLE source (id INT);
                WITH data AS (SELECT * FROM source) SELECT * FROM data;
                INSERT INTO sink SELECT * FROM source;
                """;

        FlinkSqlStatementInspector.SqlAnalysis analysis = FlinkSqlStatementInspector.analyze(sql);

        assertThat(analysis.statements()).hasSize(3);
        assertThat(analysis.hasWith()).isTrue();
        assertThat(analysis.hasSelect()).isTrue();
        assertThat(analysis.hasInsert()).isTrue();
        assertThat(analysis.singleInsert()).isTrue();
    }

    @Test
    void shouldNeverExecuteSetStatementsInsideComments() {
        String sql = """
                -- DROP TABLE IF EXISTS `default`.dwd_crm_orders;
                -- SET 'execution.runtime-mode' = 'batch';
                CREATE CATALOG paimon WITH ('type' = 'paimon');
                USE CATALOG paimon;
                -- set 'table.exec.sink.upsert-materialize' = 'none';
                -- set 'execution.checkpointing.timeout' = '20min';
                -- set 'state.backend.type'='rocksdb';
                -- SET 'parallelism.default' = '2';
                -- set 'execution.checkpointing.interval' = '120s';
                -- SET 'table.exec.source.idle-timeout' = '30s';
                -- set 'execution.checkpointing.incremental' = 'true';
                -- SET 'pipeline.operator-chaining.enabled' = 'false';
                CREATE TABLE sink_table (id INT) WITH ('connector' = 'blackhole');
                INSERT INTO sink_table VALUES (1);
                """;

        FlinkSqlStatementInspector.SqlAnalysis analysis = FlinkSqlStatementInspector.analyze(sql);

        assertThat(analysis.statements()).hasSize(4);
        assertThat(analysis.statements()).noneMatch(statement -> statement.toUpperCase().startsWith("SET "));
        assertThat(analysis.statements()).noneMatch(statement -> statement.contains("parallelism.default"));
        assertThat(analysis.insertCount()).isEqualTo(1);
    }

    @Test
    void shouldKeepExecutableSetAndRemoveCommentedSet() {
        String sql = """
                SET 'execution.checkpointing.interval' = '30s';
                -- SET 'execution.checkpointing.interval' = '120s';
                /* SET 'state.backend.type' = 'rocksdb'; */
                INSERT INTO sink_table VALUES (1);
                """;

        FlinkSqlStatementInspector.SqlAnalysis analysis = FlinkSqlStatementInspector.analyze(sql);

        assertThat(analysis.statements()).containsExactly(
                "SET 'execution.checkpointing.interval' = '30s'",
                "INSERT INTO sink_table VALUES (1)"
        );
    }

    @Test
    void shouldNotLetSemicolonsInsideCommentsCreateExecutableStatements() {
        String sql = """
                -- ignored; SET 'parallelism.default' = '2'; SET 'pipeline.name' = 'wrong';
                /* ignored; SET 'parallelism.default' = '3'; */
                SELECT 'value;still-a-literal' AS value;
                """;

        FlinkSqlStatementInspector.SqlAnalysis analysis = FlinkSqlStatementInspector.analyze(sql);

        assertThat(analysis.statements()).containsExactly("SELECT 'value;still-a-literal' AS value");
    }

    @Test
    void shouldPreserveFlinkOptimizerHints() {
        String sql = """
                SELECT coi.order_sn
                FROM `sorting-v2`.ods_dy_future_demand dfd
                LEFT JOIN `sorting-v2`.ods_dy_production_order_relate dpor
                  ON dfd._id = JSON_VALUE(dpor.demandId, '$.$oid')
                LEFT JOIN `sorting-v2`.ods_dy_production_order dpo
                  ON dpo._id = JSON_VALUE(dpor.orderId, '$.$oid')
                LEFT JOIN `default`.dim_bpm_user dbu
                  ON CAST(dfd.salesId AS INT) = dbu.id
                LEFT JOIN `default`.dwd_crm_order_items
                  /*+ OPTIONS('consumer-id' = 'dwd-st-future-demand') */ coi
                  ON coi.order_sn = dfd.`crmOrdSn`;
                """;

        FlinkSqlStatementInspector.SqlAnalysis analysis = FlinkSqlStatementInspector.analyze(sql);

        assertThat(analysis.statements()).hasSize(1);
        assertThat(analysis.statements().get(0))
                .contains("/*+ OPTIONS('consumer-id' = 'dwd-st-future-demand') */")
                .contains("LEFT JOIN `default`.dwd_crm_order_items")
                .contains("ON coi.order_sn = dfd.`crmOrdSn`");
    }
}
