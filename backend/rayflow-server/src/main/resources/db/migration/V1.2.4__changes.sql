CREATE TABLE IF NOT EXISTS rf_open_api_key (
    id BIGSERIAL PRIMARY KEY,
    key_name VARCHAR(64) NOT NULL,
    key_prefix VARCHAR(16) NOT NULL,
    key_hash VARCHAR(64) NOT NULL,
    tenant_id BIGINT NOT NULL REFERENCES rf_tenant(id),
    created_by BIGINT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted INT NOT NULL DEFAULT 0
);

CREATE UNIQUE INDEX IF NOT EXISTS uk_open_api_key_hash
    ON rf_open_api_key(key_hash) WHERE deleted = 0;
CREATE UNIQUE INDEX IF NOT EXISTS uk_open_api_key_tenant_name
    ON rf_open_api_key(tenant_id, lower(key_name)) WHERE deleted = 0;

INSERT INTO rf_open_api_key (key_name, key_prefix, key_hash, tenant_id, created_by, created_at, updated_at, deleted)
SELECT '默认密钥', key_prefix, key_hash, tenant_id, created_by, created_at, updated_at, 0
FROM rf_open_api_config
WHERE deleted = 0 AND key_hash IS NOT NULL AND key_prefix IS NOT NULL
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS rf_plugin_installation (
    id BIGSERIAL PRIMARY KEY,
    plugin_key VARCHAR(64) NOT NULL,
    installed_version VARCHAR(32) NOT NULL,
    tenant_id BIGINT NOT NULL REFERENCES rf_tenant(id),
    created_by BIGINT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted INT NOT NULL DEFAULT 0
);

CREATE UNIQUE INDEX IF NOT EXISTS uk_plugin_installation_tenant_key
    ON rf_plugin_installation(tenant_id, plugin_key) WHERE deleted = 0;

INSERT INTO rf_plugin_installation (plugin_key, installed_version, tenant_id, created_by)
SELECT 'job-difference-comparison', '1.0.0', tenant_id, created_by
FROM rf_flink_job_comparison_source
WHERE deleted = 0
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS rf_streampark_migration_source (
    id BIGSERIAL PRIMARY KEY,
    host VARCHAR(255) NOT NULL,
    port INT NOT NULL DEFAULT 3306,
    database_name VARCHAR(128) NOT NULL,
    username VARCHAR(128) NOT NULL,
    encrypted_password TEXT NOT NULL,
    tenant_id BIGINT NOT NULL REFERENCES rf_tenant(id),
    created_by BIGINT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted INT NOT NULL DEFAULT 0
);

CREATE UNIQUE INDEX IF NOT EXISTS uk_streampark_migration_source_tenant
    ON rf_streampark_migration_source(tenant_id) WHERE deleted = 0;

DROP TABLE IF EXISTS rf_flink_job_baseline;
