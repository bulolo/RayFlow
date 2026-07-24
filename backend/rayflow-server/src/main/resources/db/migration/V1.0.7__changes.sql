ALTER TABLE rf_debezium_cdc_job
    ADD COLUMN IF NOT EXISTS cdc_status VARCHAR(32),
    ADD COLUMN IF NOT EXISTS cdc_detail TEXT,
    ADD COLUMN IF NOT EXISTS cdc_checked_at TIMESTAMP;

ALTER TABLE rf_debezium_connector
    ADD COLUMN IF NOT EXISTS offset_storage_topic VARCHAR(255),
    ADD COLUMN IF NOT EXISTS connection_status VARCHAR(32);

UPDATE rf_debezium_connector
SET connection_status = CASE
    WHEN status = 'UNREACHABLE' THEN 'UNREACHABLE'
    WHEN status = 'ACTIVE' THEN 'ACTIVE'
    ELSE COALESCE(connection_status, 'UNTESTED')
END
WHERE connection_status IS NULL;

UPDATE rf_debezium_connector
SET status = 'ACTIVE'
WHERE status = 'UNREACHABLE';

ALTER TABLE rf_starrocks_connection
    ADD COLUMN IF NOT EXISTS connection_status VARCHAR(32);

UPDATE rf_starrocks_connection
SET connection_status = CASE
    WHEN status = 'UNREACHABLE' THEN 'UNREACHABLE'
    WHEN status = 'ACTIVE' THEN 'ACTIVE'
    ELSE COALESCE(connection_status, 'UNTESTED')
END
WHERE connection_status IS NULL;

UPDATE rf_starrocks_connection
SET status = 'ACTIVE'
WHERE status = 'UNREACHABLE';

ALTER TABLE rf_paimon_catalog
    ADD COLUMN IF NOT EXISTS connection_status VARCHAR(32);

UPDATE rf_paimon_catalog
SET connection_status = CASE
    WHEN status = 'UNREACHABLE' THEN 'UNREACHABLE'
    WHEN status = 'ACTIVE' THEN 'ACTIVE'
    ELSE COALESCE(connection_status, 'UNTESTED')
END
WHERE connection_status IS NULL;

UPDATE rf_paimon_catalog
SET status = 'ACTIVE'
WHERE status = 'UNREACHABLE';

ALTER TABLE rf_fluss_cluster
    ADD COLUMN IF NOT EXISTS connection_status VARCHAR(32);

UPDATE rf_fluss_cluster
SET connection_status = CASE
    WHEN status = 'UNREACHABLE' THEN 'UNREACHABLE'
    WHEN status = 'ACTIVE' THEN 'ACTIVE'
    ELSE COALESCE(connection_status, 'UNTESTED')
END
WHERE connection_status IS NULL;

UPDATE rf_fluss_cluster
SET status = 'ACTIVE'
WHERE status = 'UNREACHABLE';
