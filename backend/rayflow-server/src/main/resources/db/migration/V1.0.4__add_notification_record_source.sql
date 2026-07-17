ALTER TABLE rf_notification_record
    ADD COLUMN IF NOT EXISTS source_type VARCHAR(32),
    ADD COLUMN IF NOT EXISTS source_id BIGINT,
    ADD COLUMN IF NOT EXISTS source_name VARCHAR(256);

CREATE INDEX IF NOT EXISTS idx_notification_record_source
    ON rf_notification_record(tenant_id, source_type, source_id, created_at DESC);
