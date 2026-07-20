CREATE TABLE IF NOT EXISTS rf_debezium_cdc_job_deployment (
    id                  BIGSERIAL PRIMARY KEY,
    job_id              BIGINT       NOT NULL REFERENCES rf_debezium_cdc_job(id),
    connector_id        BIGINT       NOT NULL REFERENCES rf_debezium_connector(id),
    remote_name         VARCHAR(128) NOT NULL,
    deployment_status   VARCHAR(32)  NOT NULL DEFAULT 'SUBMITTED',
    remote_state        VARCHAR(32),
    last_error          TEXT,
    deployed_at         TIMESTAMP,
    tenant_id           BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             INT          NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_debezium_cdc_job_deployment_tenant
    ON rf_debezium_cdc_job_deployment(tenant_id);

CREATE INDEX IF NOT EXISTS idx_debezium_cdc_job_deployment_job
    ON rf_debezium_cdc_job_deployment(job_id);

CREATE INDEX IF NOT EXISTS idx_debezium_cdc_job_deployment_connector
    ON rf_debezium_cdc_job_deployment(connector_id);

CREATE UNIQUE INDEX IF NOT EXISTS uk_debezium_cdc_job_deployment_target
    ON rf_debezium_cdc_job_deployment(tenant_id, job_id, connector_id)
    WHERE deleted = 0;
