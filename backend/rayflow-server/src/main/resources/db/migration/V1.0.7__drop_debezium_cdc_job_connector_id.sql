DROP INDEX IF EXISTS idx_debezium_cdc_job_connector;

ALTER TABLE rf_debezium_cdc_job
    DROP COLUMN IF EXISTS connector_id;
