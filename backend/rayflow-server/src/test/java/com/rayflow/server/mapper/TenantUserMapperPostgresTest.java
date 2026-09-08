package com.rayflow.server.mapper;

import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Select;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

import java.sql.DriverManager;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.assertFalse;

/** Run against a disposable PostgreSQL database, using a transaction-local shadow table. */
@EnabledIfEnvironmentVariable(named = "RAYFLOW_TEST_POSTGRES_URL", matches = ".+")
class TenantUserMapperPostgresTest {
    @Test
    void bootstrapExistenceQueriesIncludeDeletedAccountsAndWorkspaces() throws Exception {
        String userSql = String.join("\n", UserMapper.class.getMethod("existsBootstrapUsername", String.class)
                .getAnnotation(Select.class).value()).replace("#{username}", "?");
        String tenantSql = String.join("\n", TenantMapper.class.getMethod("existsBootstrapDefaultTenant")
                .getAnnotation(Select.class).value());
        try (var connection = DriverManager.getConnection(System.getenv("RAYFLOW_TEST_POSTGRES_URL"))) {
            connection.setAutoCommit(false);
            try {
                try (var statement = connection.createStatement()) {
                    statement.execute("CREATE TEMP TABLE rf_user (username TEXT, deleted INT) ON COMMIT DROP");
                    statement.execute("CREATE TEMP TABLE rf_tenant (tenant_slug TEXT, deleted INT) ON COMMIT DROP");
                    try (var rows = statement.executeQuery(tenantSql)) {
                        rows.next();
                        assertFalse(rows.getBoolean(1));
                    }
                    statement.execute("INSERT INTO rf_user VALUES ('removed-admin', 1)");
                    statement.execute("INSERT INTO rf_tenant VALUES ('default', 1)");
                    try (var rows = statement.executeQuery(tenantSql)) {
                        rows.next();
                        assertTrue(rows.getBoolean(1));
                    }
                }
                try (var statement = connection.prepareStatement(userSql)) {
                    statement.setString(1, "removed-admin");
                    try (var rows = statement.executeQuery()) {
                        rows.next();
                        assertTrue(rows.getBoolean(1));
                    }
                    statement.setString(1, "new-admin");
                    try (var rows = statement.executeQuery()) {
                        rows.next();
                        assertFalse(rows.getBoolean(1));
                    }
                }
            } finally {
                connection.rollback();
            }
        }
    }

    @Test
    void bootstrapPreservesRemovedMembershipsAndExistingRolesAndIsRepeatable() throws Exception {
        String sql = String.join("\n", TenantUserMapper.class
                .getMethod("insertBootstrapMembershipIfAbsent", Long.class, Long.class, String.class)
                .getAnnotation(Insert.class).value())
                .replace("#{tenantId}", "?").replace("#{userId}", "?").replace("#{tenantRole}", "?");
        try (var connection = DriverManager.getConnection(System.getenv("RAYFLOW_TEST_POSTGRES_URL"))) {
            connection.setAutoCommit(false);
            try {
                try (var statement = connection.createStatement()) {
                    statement.execute("""
                            CREATE TEMP TABLE rf_tenant_user (
                                id BIGSERIAL PRIMARY KEY,
                                tenant_id BIGINT NOT NULL,
                                user_id BIGINT NOT NULL,
                                tenant_role VARCHAR(32) NOT NULL,
                                deleted INT NOT NULL DEFAULT 0,
                                UNIQUE (tenant_id, user_id)
                            ) ON COMMIT DROP
                            """);
                    statement.execute("INSERT INTO rf_tenant_user (tenant_id,user_id,tenant_role,deleted) VALUES "
                            + "(1,5,'MEMBER',1),(1,6,'MEMBER',1),(1,7,'MEMBER',1),(1,8,'ADMIN',0)");
                }
                try (var insert = connection.prepareStatement(sql)) {
                    insert.setLong(1, 1L);
                    insert.setString(3, "MEMBER");
                    for (long userId : new long[]{5, 6, 7, 8}) {
                        insert.setLong(2, userId);
                        assertEquals(0, insert.executeUpdate());
                    }
                    insert.setLong(2, 9L);
                    assertEquals(1, insert.executeUpdate());
                    assertEquals(0, insert.executeUpdate());
                }
                try (var statement = connection.createStatement();
                     var rows = statement.executeQuery("SELECT count(*), count(*) FILTER (WHERE deleted=1), "
                             + "count(*) FILTER (WHERE user_id=8 AND tenant_role='ADMIN') FROM rf_tenant_user")) {
                    rows.next();
                    assertEquals(5, rows.getInt(1));
                    assertEquals(3, rows.getInt(2));
                    assertEquals(1, rows.getInt(3));
                }
            } finally {
                connection.rollback();
            }
        }
    }
}
