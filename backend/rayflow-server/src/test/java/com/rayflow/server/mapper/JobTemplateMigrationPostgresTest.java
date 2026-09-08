package com.rayflow.server.mapper;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import java.sql.DriverManager;
import java.nio.charset.StandardCharsets;
import static org.junit.jupiter.api.Assertions.*;

@EnabledIfEnvironmentVariable(named = "RAYFLOW_TEST_POSTGRES_URL", matches = ".+")
class JobTemplateMigrationPostgresTest {
    @Test
    void upgradesOldTemplatesWithoutChangingTheirContentAndSeparatesTypes() throws Exception {
        try (var connection = DriverManager.getConnection(System.getenv("RAYFLOW_TEST_POSTGRES_URL"))) {
            connection.setAutoCommit(false);
            try (var statement = connection.createStatement()) {
                statement.execute("""
                    CREATE TEMP TABLE rf_flink_job_template (
                        id BIGSERIAL PRIMARY KEY, template_name TEXT, template_category TEXT,
                        description TEXT, content TEXT, sort_order INT, status TEXT, deleted INT DEFAULT 0
                    ) ON COMMIT DROP
                    """);
                statement.execute("CREATE UNIQUE INDEX uk_flink_job_template_category_name ON rf_flink_job_template(template_category, template_name) WHERE deleted=0");
                statement.execute("INSERT INTO rf_flink_job_template(template_name, template_category, content, status) VALUES ('old', 'learning', 'SELECT 1;', 'INACTIVE')");
                try (var input = getClass().getResourceAsStream("/db/migration/V1.2.9__changes.sql")) {
                    assertNotNull(input);
                    statement.execute(new String(input.readAllBytes(), StandardCharsets.UTF_8));
                }
                try (var rows = statement.executeQuery("SELECT job_type, content, status FROM rf_flink_job_template WHERE template_name='old'")) {
                    assertTrue(rows.next());
                    assertEquals("SQL", rows.getString(1));
                    assertEquals("SELECT 1;", rows.getString(2));
                    assertEquals("INACTIVE", rows.getString(3));
                }
                statement.execute("INSERT INTO rf_flink_job_template(template_name, template_category, job_type, content) VALUES ('old', 'learning', 'SHELL', 'hostname')");
                try (var rows = statement.executeQuery("SELECT count(*) FROM rf_flink_job_template WHERE job_type='SHELL'")) {
                    rows.next();
                    assertEquals(6, rows.getInt(1));
                }
                try (var rows = statement.executeQuery("SELECT template_name, content FROM rf_flink_job_template WHERE job_type='SHELL'")) {
                    while (rows.next()) {
                        Process syntaxCheck = new ProcessBuilder("bash", "-n").redirectErrorStream(true).start();
                        try (var input = syntaxCheck.getOutputStream()) {
                            input.write(rows.getString(2).getBytes(StandardCharsets.UTF_8));
                        }
                        String output = new String(syntaxCheck.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
                        assertEquals(0, syntaxCheck.waitFor(), rows.getString(1) + ": " + output);
                    }
                }
            } finally {
                connection.rollback();
            }
        }
    }
}
