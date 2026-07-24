CREATE TABLE IF NOT EXISTS rf_kafka_cluster (
    id                  BIGSERIAL PRIMARY KEY,
    cluster_name        VARCHAR(128) NOT NULL,
    bootstrap_servers   VARCHAR(512) NOT NULL,
    security_protocol   VARCHAR(64)  NOT NULL DEFAULT 'PLAINTEXT',
    sasl_mechanism      VARCHAR(64),
    username            VARCHAR(128),
    password            VARCHAR(256),
    connection_status   VARCHAR(32)  NOT NULL DEFAULT 'UNTESTED',
    status              VARCHAR(32)  NOT NULL DEFAULT 'ACTIVE',
    description         TEXT,
    tenant_id           BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             INT          NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_kafka_cluster_tenant
    ON rf_kafka_cluster(tenant_id);

CREATE UNIQUE INDEX IF NOT EXISTS uk_kafka_cluster_tenant_name
    ON rf_kafka_cluster(tenant_id, cluster_name)
    WHERE deleted = 0;
