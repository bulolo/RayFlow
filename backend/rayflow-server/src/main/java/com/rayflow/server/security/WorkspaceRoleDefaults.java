package com.rayflow.server.security;

import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/** Default workspace roles and their initial permission grants. */
public final class WorkspaceRoleDefaults {

    public static final String ADMIN = "ADMIN";
    public static final String DEVOPS = "DEVOPS";
    public static final String READ_ONLY = "READ_ONLY";

    public record Role(String key, String name, String description, List<String> permissionKeys) {
    }

    private static final List<Role> ROLES = List.of(
            new Role(ADMIN, "管理员", "管理工作空间成员、角色、作业和资源。", WorkspacePermissionCatalog.allKeys()),
            new Role(DEVOPS, "开发运维", "开发、发布和运行作业，管理工作流与常用资源。", developerPermissions()),
            new Role(READ_ONLY, "只读", "查看工作空间资源和执行记录。", readPermissions())
    );

    private WorkspaceRoleDefaults() {
    }

    public static List<Role> roles() {
        return ROLES;
    }

    private static List<String> readPermissions() {
        return WorkspacePermissionCatalog.allKeys().stream()
                .filter(key -> key.endsWith(":read") || key.endsWith(":query"))
                .toList();
    }

    private static List<String> developerPermissions() {
        Set<String> selected = new LinkedHashSet<>();
        addModule(selected, "overview");
        addModule(selected, "flink-job");
        addModule(selected, WorkspacePermissionCatalog.DB_SQL_JOB);
        addModule(selected, "shell-job");
        addModule(selected, "scheduler");
        addModule(selected, "variable");
        selected.addAll(List.of(
                "flink-runtime:read", "flink-runtime:session", "flink-runtime:gateway", "jar-resource:read",
                "server:read", "data-source:read", "data-source:query", "paimon:read", "paimon:query", "starrocks:read", "starrocks:query", "kafka:read", "kafka:topic-config", "fluss:read",
                "debezium:read", "object-storage:read", "alert:read"));
        return WorkspacePermissionCatalog.orderedKeys(selected);
    }

    private static void addModule(Set<String> selected, String moduleKey) {
        WorkspacePermissionCatalog.modules().stream()
                .filter(module -> module.key().equals(moduleKey))
                .flatMap(module -> module.actions().stream())
                .map(WorkspacePermissionCatalog.Action::key)
                .forEach(selected::add);
    }
}
