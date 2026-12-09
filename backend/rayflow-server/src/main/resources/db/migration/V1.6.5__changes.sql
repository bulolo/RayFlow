-- ==============================================================================
-- RayFlow 1.6.5 changes
-- 约束:
--   1. 当前版本发布前的结构变更统一追加到此文件
--   2. 版本发布后禁止回写、重命名或删除此文件
-- ==============================================================================

-- Migrate the legacy StarRocks SQL job permission key to the database SQL key.
-- Keep a role's direct DB SQL grant when both legacy and current keys exist.
DELETE FROM rf_workspace_role_permission legacy
USING rf_workspace_role_permission current_grant
WHERE legacy.tenant_id = current_grant.tenant_id
  AND legacy.role_id = current_grant.role_id
  AND starts_with(legacy.permission_key, 'starrocks-sql-job:')
  AND current_grant.permission_key = 'db-sql-job:' || split_part(legacy.permission_key, ':', 2);

UPDATE rf_workspace_role_permission
SET permission_key = 'db-sql-job:' || split_part(permission_key, ':', 2)
WHERE starts_with(permission_key, 'starrocks-sql-job:');

-- Keep the data-source preview permission change from V1.6.4.1 in this unreleased version.
INSERT INTO rf_workspace_role_permission (tenant_id, role_id, permission_key)
SELECT role.tenant_id, role.id, 'data-source:query'
FROM rf_workspace_role role
JOIN rf_workspace_role_permission permission
    ON permission.tenant_id = role.tenant_id
    AND permission.role_id = role.id
    AND permission.permission_key = 'data-source:read'
WHERE role.system_key IN ('DEVOPS', 'READ_ONLY') AND role.deleted = 0
ON CONFLICT DO NOTHING;

-- SQL execution capabilities are controlled by the data-source configuration.
ALTER TABLE rf_data_source
    ADD COLUMN IF NOT EXISTS database_sql_allowed_operations VARCHAR(64) NOT NULL DEFAULT 'QUERY';

-- StarRocks uses a legacy connection table and API, with the same DB SQL operation policy.
-- Preserve existing QUERY + COMMAND behavior; newly created connections default to QUERY.
ALTER TABLE rf_starrocks_connection
    ADD COLUMN IF NOT EXISTS database_sql_allowed_operations VARCHAR(64) NOT NULL DEFAULT 'QUERY';
UPDATE rf_starrocks_connection SET database_sql_allowed_operations = 'QUERY,COMMAND'
WHERE database_sql_allowed_operations = 'QUERY';

-- Reusable SQL Server stored-procedure deployment definitions and per-data-source outcomes.
CREATE TABLE IF NOT EXISTS rf_sqlserver_procedure_deployment_job (
    id                  BIGSERIAL PRIMARY KEY,
    job_name            VARCHAR(128) NOT NULL,
    group_name          VARCHAR(64),
    sql_content         TEXT NOT NULL,
    procedure_schema    VARCHAR(128) NOT NULL,
    procedure_name      VARCHAR(128) NOT NULL,
    status              VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
    description         TEXT,
    tenant_id           BIGINT NOT NULL REFERENCES rf_tenant(id),
    created_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             INT NOT NULL DEFAULT 0
);

CREATE UNIQUE INDEX IF NOT EXISTS uk_sqlserver_procedure_deployment_job_tenant_name
    ON rf_sqlserver_procedure_deployment_job(tenant_id, job_name) WHERE deleted = 0;
CREATE INDEX IF NOT EXISTS idx_sqlserver_procedure_deployment_job_tenant
    ON rf_sqlserver_procedure_deployment_job(tenant_id);

CREATE TABLE IF NOT EXISTS rf_sqlserver_procedure_deployment_record (
    id                  BIGSERIAL PRIMARY KEY,
    job_id              BIGINT NOT NULL REFERENCES rf_sqlserver_procedure_deployment_job(id),
    data_source_id      BIGINT NOT NULL REFERENCES rf_data_source(id),
    deployment_status   VARCHAR(32) NOT NULL DEFAULT 'DRAFT',
    last_error          TEXT,
    deployed_at         TIMESTAMP,
    tenant_id           BIGINT NOT NULL REFERENCES rf_tenant(id),
    created_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             INT NOT NULL DEFAULT 0
);

CREATE UNIQUE INDEX IF NOT EXISTS uk_sqlserver_procedure_deployment_record
    ON rf_sqlserver_procedure_deployment_record(tenant_id, job_id, data_source_id) WHERE deleted = 0;
