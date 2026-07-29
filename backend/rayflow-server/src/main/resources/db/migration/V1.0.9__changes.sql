CREATE TABLE IF NOT EXISTS rf_system_meta (
    id              INTEGER PRIMARY KEY,
    installation_id VARCHAR(128) NOT NULL,
    created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_rf_system_meta_singleton CHECK (id = 1)
);

INSERT INTO rf_system_meta (id, installation_id)
VALUES (1, gen_random_uuid()::text)
ON CONFLICT (id) DO NOTHING;
