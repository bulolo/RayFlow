CREATE TABLE IF NOT EXISTS rf_open_api_config (
    id BIGSERIAL PRIMARY KEY,
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    key_prefix VARCHAR(16),
    key_hash VARCHAR(64),
    tenant_id BIGINT NOT NULL REFERENCES rf_tenant(id),
    created_by BIGINT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted INT NOT NULL DEFAULT 0
);

CREATE UNIQUE INDEX IF NOT EXISTS uk_open_api_config_tenant
    ON rf_open_api_config(tenant_id) WHERE deleted = 0;
CREATE UNIQUE INDEX IF NOT EXISTS uk_open_api_config_key_hash
    ON rf_open_api_config(key_hash) WHERE deleted = 0 AND key_hash IS NOT NULL;

CREATE TABLE IF NOT EXISTS rf_flink_job_comparison_source (
    id BIGSERIAL PRIMARY KEY,
    source_name VARCHAR(128) NOT NULL,
    base_url VARCHAR(512) NOT NULL,
    workspace_slug VARCHAR(64) NOT NULL,
    encrypted_api_key TEXT NOT NULL,
    tenant_id BIGINT NOT NULL REFERENCES rf_tenant(id),
    created_by BIGINT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted INT NOT NULL DEFAULT 0
);

CREATE UNIQUE INDEX IF NOT EXISTS uk_flink_job_comparison_source_tenant
    ON rf_flink_job_comparison_source(tenant_id) WHERE deleted = 0;
