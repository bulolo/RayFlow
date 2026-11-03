-- Keep the creator and last editor for Debezium and StarRocks deployment jobs.
ALTER TABLE rf_starrocks_deployment_job
    ADD COLUMN IF NOT EXISTS created_by BIGINT,
    ADD COLUMN IF NOT EXISTS updated_by BIGINT;

ALTER TABLE rf_debezium_cdc_job
    ADD COLUMN IF NOT EXISTS created_by BIGINT,
    ADD COLUMN IF NOT EXISTS updated_by BIGINT;
