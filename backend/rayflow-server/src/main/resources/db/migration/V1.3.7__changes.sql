-- Dependency preparation is isolated from runtime libraries and existing JAR resources.
CREATE TABLE rf_flink_dependency_artifact (
    id BIGSERIAL PRIMARY KEY,
    tenant_id BIGINT NOT NULL REFERENCES rf_tenant(id),
    profile_id VARCHAR(80) NOT NULL,
    component_id VARCHAR(100) NOT NULL,
    version VARCHAR(80) NOT NULL,
    storage_uri TEXT NOT NULL,
    checksum VARCHAR(80) NOT NULL,
    byte_size BIGINT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'READY',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (tenant_id, profile_id, component_id, version, checksum)
);
CREATE INDEX idx_dependency_artifact_tenant ON rf_flink_dependency_artifact(tenant_id, profile_id);

CREATE TABLE rf_flink_dependency_task (
    id VARCHAR(36) PRIMARY KEY,
    tenant_id BIGINT NOT NULL REFERENCES rf_tenant(id),
    profile_id VARCHAR(80) NOT NULL,
    action VARCHAR(20) NOT NULL,
    status VARCHAR(20) NOT NULL,
    request_json TEXT NOT NULL,
    progress_json TEXT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX uk_dependency_task_active ON rf_flink_dependency_task(tenant_id)
    WHERE status IN ('QUEUED', 'RUNNING');
CREATE INDEX idx_dependency_task_tenant_created ON rf_flink_dependency_task(tenant_id, created_at DESC);
