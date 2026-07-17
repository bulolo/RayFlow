package com.rayflow.server.service.submit;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class FlinkSqlStatementInspectorTest {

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
}
