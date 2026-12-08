CREATE TABLE rf_data_source (
    id                  BIGSERIAL PRIMARY KEY,
    tenant_id           BIGINT NOT NULL REFERENCES rf_tenant(id),
    connection_name     VARCHAR(128) NOT NULL,
    engine              VARCHAR(24) NOT NULL CHECK (engine IN ('MYSQL', 'SQLSERVER', 'POSTGRESQL', 'MONGODB', 'DORIS')),
    address             VARCHAR(512) NOT NULL,
    port                INTEGER,
    database_name       VARCHAR(128),
    namespace_name      VARCHAR(128),
    username            VARCHAR(128),
    password            TEXT,
    tls                 BOOLEAN NOT NULL DEFAULT FALSE,
    status              VARCHAR(16) NOT NULL DEFAULT 'ACTIVE',
    description         VARCHAR(512),
    connection_status   VARCHAR(16) NOT NULL DEFAULT 'UNTESTED',
    checked_at          TIMESTAMP,
    created_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             INTEGER NOT NULL DEFAULT 0
);

CREATE UNIQUE INDEX uk_data_source_tenant_name
    ON rf_data_source(tenant_id, connection_name) WHERE deleted = 0;

ALTER TABLE rf_starrocks_connection ADD COLUMN checked_at TIMESTAMP;

INSERT INTO rf_workspace_role_permission (tenant_id, role_id, permission_key)
SELECT tenant_id, id, 'data-source:read'
FROM rf_workspace_role
WHERE system_key IN ('DEVOPS', 'READ_ONLY') AND deleted = 0
ON CONFLICT DO NOTHING;
