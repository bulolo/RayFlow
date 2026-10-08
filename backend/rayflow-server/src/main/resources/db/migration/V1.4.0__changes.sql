-- ==============================================================================
-- RayFlow 1.4.0 changes
-- Role definitions and permission grants are workspace-scoped configuration.
-- Member assignments are stored separately. Permission enforcement remains independent
-- from the legacy ADMIN/MEMBER authorization until endpoint-level checks are migrated.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS rf_workspace_role (
    id              BIGSERIAL PRIMARY KEY,
    tenant_id       BIGINT       NOT NULL REFERENCES rf_tenant(id),
    system_key      VARCHAR(32),
    role_name       VARCHAR(40)  NOT NULL,
    description     VARCHAR(200) NOT NULL DEFAULT '',
    created_by      BIGINT       REFERENCES rf_user(id),
    created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted         INT          NOT NULL DEFAULT 0,
    permissions_initialized BOOLEAN NOT NULL DEFAULT FALSE,
    CONSTRAINT uk_rf_workspace_role_tenant_id UNIQUE (tenant_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uk_rf_workspace_role_tenant_name
    ON rf_workspace_role(tenant_id, LOWER(role_name))
    WHERE deleted = 0;

CREATE UNIQUE INDEX IF NOT EXISTS uk_rf_workspace_role_tenant_system_key
    ON rf_workspace_role(tenant_id, system_key)
    WHERE deleted = 0 AND system_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_rf_workspace_role_tenant_updated
    ON rf_workspace_role(tenant_id, updated_at DESC, id DESC)
    WHERE deleted = 0;

CREATE TABLE IF NOT EXISTS rf_workspace_role_permission (
    id              BIGSERIAL PRIMARY KEY,
    tenant_id       BIGINT       NOT NULL REFERENCES rf_tenant(id),
    role_id         BIGINT       NOT NULL,
    permission_key  VARCHAR(128) NOT NULL,
    created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_rf_workspace_role_permission_role
        FOREIGN KEY (tenant_id, role_id)
        REFERENCES rf_workspace_role(tenant_id, id)
        ON DELETE CASCADE,
    CONSTRAINT uk_rf_workspace_role_permission UNIQUE (tenant_id, role_id, permission_key)
);

CREATE INDEX IF NOT EXISTS idx_rf_workspace_role_permission_tenant_role
    ON rf_workspace_role_permission(tenant_id, role_id);

CREATE TABLE IF NOT EXISTS rf_tenant_user_role (
    tenant_id       BIGINT       NOT NULL,
    user_id         BIGINT       NOT NULL,
    role_id         BIGINT       NOT NULL,
    created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_rf_tenant_user_role PRIMARY KEY (tenant_id, user_id, role_id),
    CONSTRAINT fk_rf_tenant_user_role_member
        FOREIGN KEY (tenant_id, user_id)
        REFERENCES rf_tenant_user(tenant_id, user_id)
        ON DELETE CASCADE,
    CONSTRAINT fk_rf_tenant_user_role_role
        FOREIGN KEY (tenant_id, role_id)
        REFERENCES rf_workspace_role(tenant_id, id)
        ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_rf_tenant_user_role_tenant_role
    ON rf_tenant_user_role(tenant_id, role_id, user_id);

-- Seed standard roles in each existing workspace. Before role management existed,
-- all existing active members had full access. Preserve it in the legacy field
-- because older endpoints still use tenant_role for administrator checks.
INSERT INTO rf_workspace_role (tenant_id, system_key, role_name, description)
SELECT t.id, defaults.system_key, defaults.role_name, defaults.description
FROM rf_tenant t
CROSS JOIN (VALUES
    ('ADMIN', '管理员', '管理工作空间成员、角色、作业和资源。'),
    ('DEVOPS', '开发运维', '开发、发布和运行作业，管理工作流与常用资源。'),
    ('READ_ONLY', '只读', '查看工作空间资源和执行记录。')
) AS defaults(system_key, role_name, description)
ON CONFLICT DO NOTHING;

UPDATE rf_tenant_user
SET tenant_role = 'ADMIN', updated_at = CURRENT_TIMESTAMP
WHERE deleted = 0;

INSERT INTO rf_tenant_user_role (tenant_id, user_id, role_id)
SELECT membership.tenant_id, membership.user_id, role.id
FROM rf_tenant_user membership
JOIN rf_workspace_role role
  ON role.tenant_id = membership.tenant_id
 AND role.system_key = 'ADMIN'
 AND role.deleted = 0
WHERE membership.deleted = 0
ON CONFLICT DO NOTHING;

-- Grant administrators and developers the new Kafka Topic config operation.
INSERT INTO rf_workspace_role_permission (tenant_id, role_id, permission_key)
SELECT role.tenant_id, role.id, 'kafka:topic-config'
FROM rf_workspace_role role
WHERE role.system_key IN ('ADMIN', 'DEVOPS')
  AND role.deleted = 0
ON CONFLICT DO NOTHING;
