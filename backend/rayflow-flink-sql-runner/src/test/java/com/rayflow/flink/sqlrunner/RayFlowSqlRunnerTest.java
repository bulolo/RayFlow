package com.rayflow.flink.sqlrunner;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class RayFlowSqlRunnerTest {

    @Test
    void normalizesLeadingCommentsBeforeStatementTypeDetection() {
        String statement = """
                -- ODS: load demo events
                SET 'execution.runtime-mode' = 'batch'
                """;

        assertEquals(
                "SET 'execution.runtime-mode' = 'batch'",
                RayFlowSqlRunner.normalizeExecutableStatement(statement)
        );
    }

    @Test
    void stripsLeadingBlockComments() {
        String statement = """
                /* demo statement; with semicolon */
                INSERT INTO sink_table SELECT * FROM source_table
                """;

        assertEquals(
                "INSERT INTO sink_table SELECT * FROM source_table",
                RayFlowSqlRunner.normalizeExecutableStatement(statement)
        );
    }

    @Test
    void doesNotSplitSemicolonInsideCommentsOrStringLiterals() {
        String sql = """
                /* bootstrap; comment */
                CREATE TABLE source_table (name STRING) WITH ('connector' = 'datagen');
                INSERT INTO sink_table
                SELECT 'a;b' AS name
                FROM source_table;
                """;

        List<String> statements = RayFlowSqlRunner.splitStatements(sql);

        assertEquals(2, statements.size());
        assertTrue(
                RayFlowSqlRunner.normalizeExecutableStatement(statements.get(0))
                        .startsWith("CREATE TABLE source_table")
        );
        assertTrue(
                RayFlowSqlRunner.normalizeExecutableStatement(statements.get(1))
                        .startsWith("INSERT INTO sink_table")
        );
    }

    @Test
    void detectsStatementsThatMustUseSqlQueryForPreviewCollection() {
        assertTrue(RayFlowSqlRunner.isTableQueryStatement("SELECT * FROM source_table"));
        assertTrue(RayFlowSqlRunner.isTableQueryStatement("WITH source_cte AS (SELECT 1) SELECT * FROM source_cte"));
        assertTrue(RayFlowSqlRunner.isTableQueryStatement("VALUES (1, 'demo')"));
        assertTrue(RayFlowSqlRunner.isTableQueryStatement("TABLE source_table"));
        assertFalse(RayFlowSqlRunner.isTableQueryStatement("SHOW TABLES"));
        assertFalse(RayFlowSqlRunner.isTableQueryStatement("DESCRIBE source_table"));
    }

    @Test
    void identifiesRuntimeModeSetThatPreviewMustIgnore() {
        assertTrue(RayFlowSqlRunner.isRuntimeModeSet("SET 'execution.runtime-mode' = 'streaming'"));
        assertTrue(RayFlowSqlRunner.isRuntimeModeSet("SET \"EXECUTION.RUNTIME-MODE\" = \"BATCH\""));
        assertFalse(RayFlowSqlRunner.isRuntimeModeSet("SET 'table.local-time-zone' = 'Asia/Shanghai'"));
        assertFalse(RayFlowSqlRunner.isRuntimeModeSet("SELECT 1"));
    }

    @Test
    void ignoresRuntimeModeTextInsideComments() {
        assertFalse(RayFlowSqlRunner.isBatchRuntime("""
                SET 'execution.runtime-mode' = 'STREAMING';
                -- SET 'execution.runtime-mode' = 'batch';
                /* SET 'execution.runtime-mode' = 'batch'; */
                INSERT INTO sink_table SELECT * FROM source_table;
                """));
    }

    @Test
    void honorsExecutableBatchRuntimeModeSet() {
        assertTrue(RayFlowSqlRunner.isBatchRuntime("""
                -- SET 'execution.runtime-mode' = 'streaming';
                SET 'execution.runtime-mode' = 'BATCH';
                INSERT INTO sink_table SELECT * FROM source_table;
                """));
    }

    @Test
    void lastExecutableRuntimeModeSetWins() {
        assertTrue(RayFlowSqlRunner.isBatchRuntime("""
                SET 'execution.runtime-mode' = 'STREAMING';
                SET 'execution.runtime-mode' = 'BATCH';
                INSERT INTO sink_table SELECT * FROM source_table;
                """));
    }

    @Test
    void validatesAuthoritativeRuntimeModeArgument() {
        assertFalse(RayFlowSqlRunner.isBatchRuntimeModeArgument("STREAMING"));
        assertTrue(RayFlowSqlRunner.isBatchRuntimeModeArgument("BATCH"));
        org.junit.jupiter.api.Assertions.assertThrows(
                IllegalArgumentException.class,
                () -> RayFlowSqlRunner.isBatchRuntimeModeArgument("stream")
        );
    }

    @Test
    void detectsOnlyExecutableRuntimeModeSettings() {
        assertTrue(RayFlowSqlRunner.hasRuntimeModeSet(
                "-- ignored\nSET 'execution.runtime-mode' = 'batch'"
        ));
        assertFalse(RayFlowSqlRunner.hasRuntimeModeSet(
                "-- SET 'execution.runtime-mode' = 'batch';\nSELECT 1"
        ));
    }

    @Test
    void sqlRuntimeModeOverridesFallbackSelection() {
        String sql = "SET 'execution.runtime-mode' = 'BATCH'; SELECT 1";

        assertTrue(RayFlowSqlRunner.resolveBatchRuntime(sql, "STREAMING"));
        assertTrue(RayFlowSqlRunner.resolveBatchRuntime("SELECT 1", "BATCH"));
        assertFalse(RayFlowSqlRunner.resolveBatchRuntime("SELECT 1", "STREAMING"));
    }

    @Test
    void rewritesOnlyInsertTargetAndPreservesTargetColumnMapping() {
        String sql = "INSERT INTO catalog_a.db_a.sink_table (target_b, target_a) "
                + "SELECT source_b, source_a FROM source_table";

        assertEquals(
                "INSERT INTO __rayflow_preview_sink (target_b, target_a) "
                        + "SELECT source_b, source_a FROM source_table",
                RayFlowSqlRunner.rewriteInsertTargetForPreview(sql, "__rayflow_preview_sink")
        );
    }

    @Test
    void rewritesQuotedInsertOverwriteTargetWithoutTouchingQuery() {
        String sql = "INSERT OVERWRITE TABLE `catalog-a`.`db-a`.`sink-table` "
                + "SELECT * FROM `catalog-a`.`db-a`.`sink-table`";

        assertEquals(
                "INSERT OVERWRITE TABLE __preview SELECT * FROM `catalog-a`.`db-a`.`sink-table`",
                RayFlowSqlRunner.rewriteInsertTargetForPreview(sql, "__preview")
        );
    }

}
