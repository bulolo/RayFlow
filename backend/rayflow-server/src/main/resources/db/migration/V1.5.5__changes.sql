ALTER TABLE rf_audit_log_record
    ADD COLUMN resource_type VARCHAR(96),
    ADD COLUMN resource_id VARCHAR(128),
    ADD COLUMN resource_name VARCHAR(256),
    ADD COLUMN parameters TEXT,
    ADD COLUMN failure_reason VARCHAR(1000);

CREATE INDEX IF NOT EXISTS idx_rf_audit_log_record_tenant_resource
    ON rf_audit_log_record (tenant_id, resource_type, resource_id);
