CREATE TABLE IF NOT EXISTS rf_flink_udf_draft (
    id          BIGSERIAL PRIMARY KEY,
    udf_name    VARCHAR(128) NOT NULL,
    class_name  VARCHAR(256) NOT NULL,
    source_code TEXT NOT NULL,
    tenant_id   BIGINT NOT NULL REFERENCES rf_tenant(id),
    created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS uk_flink_udf_draft_tenant_name
    ON rf_flink_udf_draft(tenant_id, lower(udf_name));

CREATE TABLE IF NOT EXISTS rf_flink_udf_resource (
    id                      BIGSERIAL PRIMARY KEY,
    udf_name                VARCHAR(128) NOT NULL,
    udf_version             VARCHAR(64)  NOT NULL,
    class_name              VARCHAR(256) NOT NULL,
    function_kind           VARCHAR(32)  NOT NULL DEFAULT 'SCALAR',
    source_code             TEXT         NOT NULL,
    compatible_flink_version VARCHAR(64) NOT NULL DEFAULT '2.2.x',
    build_log               TEXT,
    jar_resource_id         BIGINT       NOT NULL REFERENCES rf_flink_jar_resource(id),
    tenant_id               BIGINT       NOT NULL REFERENCES rf_tenant(id),
    system_built_in         BOOLEAN      NOT NULL DEFAULT FALSE,
    created_at               TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at               TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted                  INT          NOT NULL DEFAULT 0,
    CONSTRAINT ck_flink_udf_function_kind CHECK (function_kind IN ('SCALAR'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uk_flink_udf_tenant_name_version
    ON rf_flink_udf_resource(tenant_id, lower(udf_name), udf_version)
    WHERE deleted = 0;

CREATE INDEX IF NOT EXISTS idx_flink_udf_tenant
    ON rf_flink_udf_resource(tenant_id, created_at DESC)
    WHERE deleted = 0;
