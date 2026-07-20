CREATE TABLE IF NOT EXISTS rf_debezium_connector (
    id                  BIGSERIAL PRIMARY KEY,
    connector_name      VARCHAR(128) NOT NULL,
    connect_url         VARCHAR(512) NOT NULL,
    status              VARCHAR(32)  NOT NULL DEFAULT 'ACTIVE',
    description         TEXT,
    tenant_id           BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             INT          NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_debezium_connector_tenant ON rf_debezium_connector(tenant_id);

CREATE UNIQUE INDEX IF NOT EXISTS uk_debezium_connector_tenant_name
    ON rf_debezium_connector(tenant_id, connector_name)
    WHERE deleted = 0;

CREATE TABLE IF NOT EXISTS rf_debezium_cdc_job (
    id                  BIGSERIAL PRIMARY KEY,
    job_name            VARCHAR(128) NOT NULL,
    connector_id        BIGINT       REFERENCES rf_debezium_connector(id),
    connector_class     VARCHAR(256) NOT NULL,
    config              TEXT         NOT NULL,
    status              VARCHAR(32)  NOT NULL DEFAULT 'ACTIVE',
    description         TEXT,
    tenant_id           BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             INT          NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_debezium_cdc_job_tenant ON rf_debezium_cdc_job(tenant_id);
CREATE INDEX IF NOT EXISTS idx_debezium_cdc_job_connector ON rf_debezium_cdc_job(connector_id);

CREATE UNIQUE INDEX IF NOT EXISTS uk_debezium_cdc_job_tenant_name
    ON rf_debezium_cdc_job(tenant_id, job_name)
    WHERE deleted = 0;
