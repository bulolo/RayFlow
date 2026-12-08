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

-- StarRocks SQL 入门模板
INSERT INTO rf_job_template (
    template_name, template_category, job_type, description, job_tags, content, sort_order, status
)
VALUES (
    'Paimon Catalog 表预览',
    'StarRocks SQL 入门',
    'STARROCKS_SQL',
    '通过所选 StarRocks 连接读取已配置的 Paimon Catalog，最多返回 100 行。请替换 Catalog、数据库和表名。',
    'learning,starrocks,sql,query,paimon',
    $$-- 将 Catalog、数据库和表名替换为 StarRocks 连接中可访问的对象。
SELECT *
FROM `your_catalog`.`your_database`.`your_table`
LIMIT 100;$$,
    25,
    'ACTIVE'
)
ON CONFLICT (job_type, template_category, template_name) WHERE deleted = 0 DO NOTHING;

-- 数据库 SQL 作业的数据源引用
ALTER TABLE rf_job ADD COLUMN data_source_connection_id BIGINT REFERENCES rf_data_source(id);

ALTER TABLE rf_job ADD CONSTRAINT ck_job_single_database_connection
    CHECK (starrocks_connection_id IS NULL OR data_source_connection_id IS NULL);
