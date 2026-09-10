CREATE TABLE IF NOT EXISTS rf_platform_license (
    id BIGINT PRIMARY KEY,
    encrypted_license_key TEXT,
    updated_by BIGINT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
