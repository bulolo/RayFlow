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
}
