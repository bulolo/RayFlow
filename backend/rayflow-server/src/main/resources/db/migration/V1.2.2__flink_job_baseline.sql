CREATE TABLE IF NOT EXISTS rf_flink_job_baseline (
    id                BIGSERIAL PRIMARY KEY,
    baseline_name     VARCHAR(128) NOT NULL,
    source_file_name  VARCHAR(256),
    schema_version    INT          NOT NULL,
    snapshot_json     TEXT         NOT NULL,
    snapshot_hash     VARCHAR(64)  NOT NULL,
    job_count         INT          NOT NULL DEFAULT 0,
    status            VARCHAR(32)  NOT NULL DEFAULT 'ACTIVE',
    tenant_id         BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_by        BIGINT,
    created_at        TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at        TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted           INT          NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_flink_job_baseline_tenant
    ON rf_flink_job_baseline(tenant_id, created_at DESC)
    WHERE deleted = 0;

CREATE UNIQUE INDEX IF NOT EXISTS uk_flink_job_baseline_active
    ON rf_flink_job_baseline(tenant_id)
    WHERE deleted = 0 AND status = 'ACTIVE';
