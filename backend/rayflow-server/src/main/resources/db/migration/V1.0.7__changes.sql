ALTER TABLE rf_debezium_cdc_job
    ADD COLUMN IF NOT EXISTS cdc_status VARCHAR(32),
    ADD COLUMN IF NOT EXISTS cdc_detail TEXT,
    ADD COLUMN IF NOT EXISTS cdc_checked_at TIMESTAMP;

ALTER TABLE rf_debezium_connector
    ADD COLUMN IF NOT EXISTS offset_storage_topic VARCHAR(255);
