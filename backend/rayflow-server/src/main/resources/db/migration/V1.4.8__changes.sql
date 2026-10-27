CREATE TABLE IF NOT EXISTS rf_job_lineage (
    id BIGSERIAL PRIMARY KEY,
    tenant_id BIGINT NOT NULL REFERENCES rf_tenant(id),
    job_id BIGINT NOT NULL REFERENCES rf_job(id) ON DELETE CASCADE,
    source_table VARCHAR(1024) NOT NULL,
    target_table VARCHAR(1024) NOT NULL,
    statement_index INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_job_lineage_edge UNIQUE (tenant_id, job_id, source_table, target_table, statement_index)
);

CREATE INDEX IF NOT EXISTS idx_job_lineage_tenant_job ON rf_job_lineage(tenant_id, job_id);
CREATE INDEX IF NOT EXISTS idx_job_lineage_tenant_source ON rf_job_lineage(tenant_id, source_table);
CREATE INDEX IF NOT EXISTS idx_job_lineage_tenant_target ON rf_job_lineage(tenant_id, target_table);
