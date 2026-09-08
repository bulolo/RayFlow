-- ==============================================================================
-- Project scope (expand phase)
--
-- Compatibility guarantees:
--   * Existing identifiers and version snapshot JSON are never rewritten.
--   * project_id stays nullable during the rolling-upgrade compatibility window.
--   * Existing rows are attached to a deterministic project by relationships.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS rf_project (
    id              BIGSERIAL PRIMARY KEY,
    project_name    VARCHAR(128) NOT NULL,
    project_key     VARCHAR(64)  NOT NULL,
    description     TEXT,
    status          VARCHAR(32)  NOT NULL DEFAULT 'ACTIVE',
    is_default      BOOLEAN      NOT NULL DEFAULT FALSE,
    tenant_id       BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_by      BIGINT,
    created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted         INT          NOT NULL DEFAULT 0
);

CREATE UNIQUE INDEX IF NOT EXISTS uk_project_tenant_key
    ON rf_project(tenant_id, project_key)
    WHERE deleted = 0;

CREATE UNIQUE INDEX IF NOT EXISTS uk_project_tenant_default
    ON rf_project(tenant_id)
    WHERE is_default = TRUE AND deleted = 0;

INSERT INTO rf_project (project_name, project_key, description, status, is_default, tenant_id)
SELECT '默认项目', 'default', '历史数据兼容项目', 'ACTIVE', TRUE, tenant.id
FROM rf_tenant tenant
WHERE tenant.deleted = 0
ON CONFLICT (tenant_id, project_key) WHERE deleted = 0 DO UPDATE
SET is_default = TRUE,
    updated_at = CURRENT_TIMESTAMP;

INSERT INTO rf_project (project_name, project_key, description, status, is_default, tenant_id)
SELECT 'Learning', 'learning', 'RayFlow 学习示例项目', 'ACTIVE', FALSE, tenant.id
FROM rf_tenant tenant
WHERE tenant.tenant_slug = 'default'
  AND tenant.deleted = 0
ON CONFLICT (tenant_id, project_key) WHERE deleted = 0 DO NOTHING;

ALTER TABLE rf_job ADD COLUMN IF NOT EXISTS project_id BIGINT REFERENCES rf_project(id);
ALTER TABLE rf_job_version ADD COLUMN IF NOT EXISTS project_id BIGINT REFERENCES rf_project(id);
ALTER TABLE rf_job_execution ADD COLUMN IF NOT EXISTS project_id BIGINT REFERENCES rf_project(id);
ALTER TABLE rf_flink_savepoint ADD COLUMN IF NOT EXISTS project_id BIGINT REFERENCES rf_project(id);

ALTER TABLE rf_scheduler_workflow ADD COLUMN IF NOT EXISTS project_id BIGINT REFERENCES rf_project(id);
ALTER TABLE rf_scheduler_workflow_node ADD COLUMN IF NOT EXISTS project_id BIGINT REFERENCES rf_project(id);
ALTER TABLE rf_scheduler_workflow_edge ADD COLUMN IF NOT EXISTS project_id BIGINT REFERENCES rf_project(id);
ALTER TABLE rf_scheduler_workflow_variable ADD COLUMN IF NOT EXISTS project_id BIGINT REFERENCES rf_project(id);
ALTER TABLE rf_scheduler_workflow_version ADD COLUMN IF NOT EXISTS project_id BIGINT REFERENCES rf_project(id);
ALTER TABLE rf_scheduler_execution ADD COLUMN IF NOT EXISTS project_id BIGINT REFERENCES rf_project(id);
ALTER TABLE rf_scheduler_node_execution ADD COLUMN IF NOT EXISTS project_id BIGINT REFERENCES rf_project(id);
ALTER TABLE rf_scheduler_execution_log ADD COLUMN IF NOT EXISTS project_id BIGINT REFERENCES rf_project(id);

ALTER TABLE rf_debezium_cdc_job ADD COLUMN IF NOT EXISTS project_id BIGINT REFERENCES rf_project(id);
ALTER TABLE rf_debezium_cdc_job_deployment ADD COLUMN IF NOT EXISTS project_id BIGINT REFERENCES rf_project(id);
ALTER TABLE rf_starrocks_deployment_job ADD COLUMN IF NOT EXISTS project_id BIGINT REFERENCES rf_project(id);
ALTER TABLE rf_starrocks_deployment_record ADD COLUMN IF NOT EXISTS project_id BIGINT REFERENCES rf_project(id);

-- Root definitions: only examples in the system default workspace enter Learning.
UPDATE rf_job job
SET project_id = COALESCE(
    (
        SELECT project.id
        FROM rf_project project
        JOIN rf_tenant tenant ON tenant.id = project.tenant_id
        WHERE project.tenant_id = job.tenant_id
          AND project.project_key = 'learning'
          AND tenant.tenant_slug = 'default'
          AND (job.job_name LIKE 'learning-%' OR job.job_group LIKE 'learning/%')
          AND project.deleted = 0
        LIMIT 1
    ),
    (
        SELECT project.id
        FROM rf_project project
        WHERE project.tenant_id = job.tenant_id
          AND project.is_default = TRUE
          AND project.deleted = 0
        LIMIT 1
    )
)
WHERE job.project_id IS NULL;

UPDATE rf_scheduler_workflow workflow
SET project_id = COALESCE(
    (
        SELECT project.id
        FROM rf_project project
        JOIN rf_tenant tenant ON tenant.id = project.tenant_id
        WHERE project.tenant_id = workflow.tenant_id
          AND project.project_key = 'learning'
          AND tenant.tenant_slug = 'default'
          AND workflow.workflow_name LIKE 'learning-%'
          AND project.deleted = 0
        LIMIT 1
    ),
    (
        SELECT project.id FROM rf_project project
        WHERE project.tenant_id = workflow.tenant_id
          AND project.is_default = TRUE
          AND project.deleted = 0
        LIMIT 1
    )
)
WHERE workflow.project_id IS NULL;

UPDATE rf_debezium_cdc_job job
SET project_id = project.id
FROM rf_project project
WHERE job.project_id IS NULL
  AND project.tenant_id = job.tenant_id
  AND project.is_default = TRUE
  AND project.deleted = 0;

UPDATE rf_starrocks_deployment_job job
SET project_id = project.id
FROM rf_project project
WHERE job.project_id IS NULL
  AND project.tenant_id = job.tenant_id
  AND project.is_default = TRUE
  AND project.deleted = 0;

-- Descendants inherit ownership through immutable foreign-key relationships.
UPDATE rf_job_version child SET project_id = root.project_id
FROM rf_job root WHERE child.project_id IS NULL AND child.job_id = root.id;
UPDATE rf_job_execution child SET project_id = root.project_id
FROM rf_job root WHERE child.project_id IS NULL AND child.job_id = root.id;
UPDATE rf_flink_savepoint child SET project_id = root.project_id
FROM rf_job root WHERE child.project_id IS NULL AND child.job_id = root.id;

UPDATE rf_scheduler_workflow_node child SET project_id = root.project_id
FROM rf_scheduler_workflow root WHERE child.project_id IS NULL AND child.workflow_id = root.id;
UPDATE rf_scheduler_workflow_edge child SET project_id = root.project_id
FROM rf_scheduler_workflow root WHERE child.project_id IS NULL AND child.workflow_id = root.id;
UPDATE rf_scheduler_workflow_variable child SET project_id = root.project_id
FROM rf_scheduler_workflow root WHERE child.project_id IS NULL AND child.workflow_id = root.id;
UPDATE rf_scheduler_workflow_version child SET project_id = root.project_id
FROM rf_scheduler_workflow root WHERE child.project_id IS NULL AND child.workflow_id = root.id;
UPDATE rf_scheduler_execution child SET project_id = root.project_id
FROM rf_scheduler_workflow root WHERE child.project_id IS NULL AND child.workflow_id = root.id;
UPDATE rf_scheduler_node_execution child SET project_id = execution.project_id
FROM rf_scheduler_execution execution WHERE child.project_id IS NULL AND child.execution_id = execution.id;
UPDATE rf_scheduler_execution_log child SET project_id = execution.project_id
FROM rf_scheduler_execution execution WHERE child.project_id IS NULL AND child.execution_id = execution.id;

UPDATE rf_debezium_cdc_job_deployment child SET project_id = root.project_id
FROM rf_debezium_cdc_job root WHERE child.project_id IS NULL AND child.job_id = root.id;
UPDATE rf_starrocks_deployment_record child SET project_id = root.project_id
FROM rf_starrocks_deployment_job root WHERE child.project_id IS NULL AND child.job_id = root.id;

CREATE INDEX IF NOT EXISTS idx_job_project ON rf_job(tenant_id, project_id, updated_at DESC) WHERE deleted = 0;
CREATE INDEX IF NOT EXISTS idx_job_version_project ON rf_job_version(tenant_id, project_id, job_id, version_no DESC) WHERE deleted = 0;
CREATE INDEX IF NOT EXISTS idx_job_execution_project ON rf_job_execution(tenant_id, project_id, created_at DESC) WHERE deleted = 0;
CREATE INDEX IF NOT EXISTS idx_scheduler_workflow_project ON rf_scheduler_workflow(tenant_id, project_id, updated_at DESC) WHERE deleted = 0;
CREATE INDEX IF NOT EXISTS idx_scheduler_execution_project ON rf_scheduler_execution(tenant_id, project_id, created_at DESC) WHERE deleted = 0;
CREATE INDEX IF NOT EXISTS idx_debezium_cdc_job_project ON rf_debezium_cdc_job(tenant_id, project_id, updated_at DESC) WHERE deleted = 0;
CREATE INDEX IF NOT EXISTS idx_starrocks_deployment_job_project ON rf_starrocks_deployment_job(tenant_id, project_id, updated_at DESC) WHERE deleted = 0;

-- Rolling-upgrade bridge: a 1.2.7 application does not know project_id. Keep its
-- writes visible by deriving ownership in the database. New applications always
-- provide project_id explicitly, so this path becomes dormant after the rollout.
CREATE OR REPLACE FUNCTION rf_assign_legacy_project_scope()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.project_id IS NOT NULL THEN
        RETURN NEW;
    END IF;

    CASE TG_TABLE_NAME
        WHEN 'rf_job' THEN
            SELECT id INTO NEW.project_id FROM rf_project
            WHERE tenant_id = NEW.tenant_id AND is_default = TRUE AND deleted = 0 LIMIT 1;
        WHEN 'rf_scheduler_workflow' THEN
            SELECT id INTO NEW.project_id FROM rf_project
            WHERE tenant_id = NEW.tenant_id AND is_default = TRUE AND deleted = 0 LIMIT 1;
        WHEN 'rf_debezium_cdc_job' THEN
            SELECT id INTO NEW.project_id FROM rf_project
            WHERE tenant_id = NEW.tenant_id AND is_default = TRUE AND deleted = 0 LIMIT 1;
        WHEN 'rf_starrocks_deployment_job' THEN
            SELECT id INTO NEW.project_id FROM rf_project
            WHERE tenant_id = NEW.tenant_id AND is_default = TRUE AND deleted = 0 LIMIT 1;
        WHEN 'rf_job_version' THEN
            SELECT project_id INTO NEW.project_id FROM rf_job WHERE id = NEW.job_id;
        WHEN 'rf_job_execution' THEN
            SELECT project_id INTO NEW.project_id FROM rf_job WHERE id = NEW.job_id;
        WHEN 'rf_flink_savepoint' THEN
            SELECT project_id INTO NEW.project_id FROM rf_job WHERE id = NEW.job_id;
        WHEN 'rf_scheduler_workflow_node' THEN
            SELECT project_id INTO NEW.project_id FROM rf_scheduler_workflow WHERE id = NEW.workflow_id;
        WHEN 'rf_scheduler_workflow_edge' THEN
            SELECT project_id INTO NEW.project_id FROM rf_scheduler_workflow WHERE id = NEW.workflow_id;
        WHEN 'rf_scheduler_workflow_variable' THEN
            SELECT project_id INTO NEW.project_id FROM rf_scheduler_workflow WHERE id = NEW.workflow_id;
        WHEN 'rf_scheduler_workflow_version' THEN
            SELECT project_id INTO NEW.project_id FROM rf_scheduler_workflow WHERE id = NEW.workflow_id;
        WHEN 'rf_scheduler_execution' THEN
            SELECT project_id INTO NEW.project_id FROM rf_scheduler_workflow WHERE id = NEW.workflow_id;
        WHEN 'rf_scheduler_node_execution' THEN
            SELECT project_id INTO NEW.project_id FROM rf_scheduler_execution WHERE id = NEW.execution_id;
        WHEN 'rf_scheduler_execution_log' THEN
            SELECT project_id INTO NEW.project_id FROM rf_scheduler_execution WHERE id = NEW.execution_id;
        WHEN 'rf_debezium_cdc_job_deployment' THEN
            SELECT project_id INTO NEW.project_id FROM rf_debezium_cdc_job WHERE id = NEW.job_id;
        WHEN 'rf_starrocks_deployment_record' THEN
            SELECT project_id INTO NEW.project_id FROM rf_starrocks_deployment_job WHERE id = NEW.job_id;
        ELSE
            RAISE EXCEPTION 'Unsupported project-scoped table: %', TG_TABLE_NAME;
    END CASE;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE
    table_name TEXT;
BEGIN
    FOREACH table_name IN ARRAY ARRAY[
        'rf_job', 'rf_job_version', 'rf_job_execution', 'rf_flink_savepoint',
        'rf_scheduler_workflow', 'rf_scheduler_workflow_node', 'rf_scheduler_workflow_edge',
        'rf_scheduler_workflow_variable', 'rf_scheduler_workflow_version', 'rf_scheduler_execution',
        'rf_scheduler_node_execution', 'rf_scheduler_execution_log', 'rf_debezium_cdc_job',
        'rf_debezium_cdc_job_deployment', 'rf_starrocks_deployment_job', 'rf_starrocks_deployment_record'
    ] LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_legacy_project_scope ON %I', table_name);
        EXECUTE format(
            'CREATE TRIGGER trg_legacy_project_scope BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION rf_assign_legacy_project_scope()',
            table_name
        );
    END LOOP;
END $$;
