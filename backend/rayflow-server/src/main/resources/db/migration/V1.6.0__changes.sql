CREATE TABLE IF NOT EXISTS rf_flink_monitoring_config (
    id BIGSERIAL PRIMARY KEY,
    tenant_id BIGINT NOT NULL REFERENCES rf_tenant(id),
    prometheus_url VARCHAR(512) NOT NULL,
    namespaces TEXT NOT NULL DEFAULT '[]',
    auth_type VARCHAR(16) NOT NULL DEFAULT 'NONE',
    username VARCHAR(256),
    encrypted_secret TEXT,
    created_by BIGINT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted INT NOT NULL DEFAULT 0
);

CREATE UNIQUE INDEX IF NOT EXISTS uk_flink_monitoring_config_tenant
    ON rf_flink_monitoring_config(tenant_id) WHERE deleted = 0;
