CREATE TABLE IF NOT EXISTS rf_audit_log_config (
    tenant_id BIGINT PRIMARY KEY REFERENCES rf_tenant(id),
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    retention_days INT NOT NULL DEFAULT 180,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS rf_audit_log_record (
    id BIGSERIAL PRIMARY KEY,
    tenant_id BIGINT NOT NULL REFERENCES rf_tenant(id),
    actor_id BIGINT,
    actor_name VARCHAR(128) NOT NULL,
    operation VARCHAR(256) NOT NULL,
    http_method VARCHAR(12) NOT NULL,
    request_path VARCHAR(512) NOT NULL,
    client_ip VARCHAR(64),
    user_agent VARCHAR(512),
    outcome VARCHAR(16) NOT NULL,
    status_code INT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_rf_audit_log_record_tenant_created
    ON rf_audit_log_record (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_rf_audit_log_record_tenant_actor
    ON rf_audit_log_record (tenant_id, actor_id, created_at DESC);
