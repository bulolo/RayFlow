ALTER TABLE rf_tenant ADD COLUMN IF NOT EXISTS checkpoint_history_retention INT NOT NULL DEFAULT 10;

CREATE TABLE IF NOT EXISTS rf_flink_checkpoint_history (
    id BIGSERIAL PRIMARY KEY,
    job_id BIGINT NOT NULL,
    tenant_id BIGINT NOT NULL,
    execution_id BIGINT,
    flink_job_id VARCHAR(128),
    checkpoint_id VARCHAR(128) NOT NULL,
    checkpoint_json TEXT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_rf_checkpoint_history_job_checkpoint UNIQUE (job_id, checkpoint_id)
);
CREATE INDEX IF NOT EXISTS idx_rf_checkpoint_history_job ON rf_flink_checkpoint_history(job_id, tenant_id, id DESC);
