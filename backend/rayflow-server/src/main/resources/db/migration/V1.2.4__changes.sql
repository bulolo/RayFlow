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
