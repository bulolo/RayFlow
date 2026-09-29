-- Runtime publication updates a platform-wide S3 manifest, unlike ordinary
-- workspace tasks. Keep that operation globally serialized across tenants.
-- Match the editable catalog and component configuration limits without
-- rewriting an already applied versioned migration.
ALTER TABLE rf_flink_dependency_artifact ALTER COLUMN component_id TYPE VARCHAR(128);

CREATE UNIQUE INDEX IF NOT EXISTS uk_dependency_task_active_runtime_publish
    ON rf_flink_dependency_task(action)
    WHERE action = 'PUBLISH_RUNTIME' AND status IN ('QUEUED', 'RUNNING');

-- Dependency management is a platform capability. Keep historical workspace
-- records readable while new platform records have no workspace owner.
ALTER TABLE rf_flink_dependency_artifact ALTER COLUMN tenant_id DROP NOT NULL;
ALTER TABLE rf_flink_dependency_task ALTER COLUMN tenant_id DROP NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uk_platform_dependency_artifact_coordinate
    ON rf_flink_dependency_artifact(profile_id, component_id, version, checksum)
    WHERE tenant_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uk_platform_dependency_task_active
    ON rf_flink_dependency_task ((1))
    WHERE tenant_id IS NULL AND status IN ('QUEUED', 'RUNNING');
