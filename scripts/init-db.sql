-- ==============================================================================
-- RayFlow 数据库初始化脚本
-- ==============================================================================

-- 用户表
CREATE TABLE IF NOT EXISTS rf_user (
    id              BIGSERIAL PRIMARY KEY,
    username        VARCHAR(64)  NOT NULL UNIQUE,
    password        VARCHAR(256) NOT NULL,
    nickname        VARCHAR(64),
    email           VARCHAR(128),
    role            VARCHAR(32)  NOT NULL DEFAULT 'USER',
    status          INT          NOT NULL DEFAULT 1,
    last_login_at   TIMESTAMP,
    created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted         INT          NOT NULL DEFAULT 0
);

-- 组织表
CREATE TABLE IF NOT EXISTS rf_tenant (
    id              BIGSERIAL PRIMARY KEY,
    tenant_name     VARCHAR(128) NOT NULL,
    tenant_slug     VARCHAR(64)  NOT NULL UNIQUE,
    status          VARCHAR(32)  NOT NULL DEFAULT 'ACTIVE',
    description     TEXT,
    created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted         INT          NOT NULL DEFAULT 0
);

-- 组织成员表
CREATE TABLE IF NOT EXISTS rf_tenant_user (
    id              BIGSERIAL PRIMARY KEY,
    tenant_id       BIGINT       NOT NULL REFERENCES rf_tenant(id),
    user_id         BIGINT       NOT NULL REFERENCES rf_user(id),
    tenant_role     VARCHAR(32)  NOT NULL DEFAULT 'USER',
    created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted         INT          NOT NULL DEFAULT 0,
    CONSTRAINT uk_tenant_user UNIQUE (tenant_id, user_id)
);

-- 项目表
CREATE TABLE IF NOT EXISTS rf_project (
    id              BIGSERIAL PRIMARY KEY,
    project_name    VARCHAR(128) NOT NULL,
    description     TEXT,
    project_type    VARCHAR(32)  NOT NULL DEFAULT 'flink',
    tenant_id       BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_by      BIGINT,
    created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted         INT          NOT NULL DEFAULT 0
);

-- Flink 集群表
CREATE TABLE IF NOT EXISTS rf_flink_cluster (
    id              BIGSERIAL PRIMARY KEY,
    cluster_name    VARCHAR(128) NOT NULL,
    cluster_type    VARCHAR(32)  NOT NULL DEFAULT 'standalone',
    address         VARCHAR(256) NOT NULL,
    status          VARCHAR(32)  NOT NULL DEFAULT 'RUNNING',
    flink_version   VARCHAR(32),
    description     TEXT,
    tenant_id       BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted         INT          NOT NULL DEFAULT 0
);

-- Flink 作业表
CREATE TABLE IF NOT EXISTS rf_flink_job (
    id              BIGSERIAL PRIMARY KEY,
    project_id      BIGINT       REFERENCES rf_project(id),
    job_name        VARCHAR(256) NOT NULL,
    job_type        VARCHAR(32)  NOT NULL DEFAULT 'JAR',
    execution_mode  VARCHAR(64)  NOT NULL DEFAULT 'standalone',
    cluster_id      BIGINT       REFERENCES rf_flink_cluster(id),
    flink_job_id    VARCHAR(64),
    status          VARCHAR(32)  NOT NULL DEFAULT 'CREATED',
    content         TEXT,
    args            TEXT,
    flink_config    TEXT,
    parallelism     INT          DEFAULT 1,
    savepoint_path  VARCHAR(512),
    description     TEXT,
    tenant_id       BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_by      BIGINT,
    created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted         INT          NOT NULL DEFAULT 0
);

-- Fluss Catalog 表
CREATE TABLE IF NOT EXISTS rf_fluss_catalog (
    id                  BIGSERIAL PRIMARY KEY,
    catalog_name        VARCHAR(128) NOT NULL,
    bootstrap_servers   VARCHAR(512) NOT NULL,
    default_database    VARCHAR(128) NOT NULL DEFAULT 'default',
    status              VARCHAR(32)  NOT NULL DEFAULT 'ACTIVE',
    description         TEXT,
    tenant_id           BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             INT          NOT NULL DEFAULT 0
);

-- Fluss Topic 表
CREATE TABLE IF NOT EXISTS rf_fluss_topic (
    id                  BIGSERIAL PRIMARY KEY,
    catalog_id          BIGINT       NOT NULL,
    topic_name          VARCHAR(256) NOT NULL,
    namespace_name      VARCHAR(128) NOT NULL DEFAULT 'default',
    bucket_count        INT          DEFAULT 1,
    replication_factor  INT          DEFAULT 1,
    status              VARCHAR(32)  NOT NULL DEFAULT 'CREATED',
    description         TEXT,
    tenant_id           BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             INT          NOT NULL DEFAULT 0
);

-- Paimon Catalog 表
CREATE TABLE IF NOT EXISTS rf_paimon_catalog (
    id              BIGSERIAL PRIMARY KEY,
    catalog_name    VARCHAR(128) NOT NULL,
    warehouse       VARCHAR(512) NOT NULL,
    metastore_type  VARCHAR(64)  NOT NULL DEFAULT 'filesystem',
    options         TEXT,
    status          VARCHAR(32)  NOT NULL DEFAULT 'ACTIVE',
    description     TEXT,
    tenant_id       BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted         INT          NOT NULL DEFAULT 0
);

-- 通知渠道表
CREATE TABLE IF NOT EXISTS rf_notification_channel (
    id              BIGSERIAL PRIMARY KEY,
    name            VARCHAR(128) NOT NULL,
    type            VARCHAR(32)  NOT NULL,
    config_json     TEXT,
    enabled         INT          NOT NULL DEFAULT 1,
    tenant_id       BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted         INT          NOT NULL DEFAULT 0
);

-- 索引
CREATE INDEX IF NOT EXISTS idx_flink_job_project ON rf_flink_job(project_id);
CREATE INDEX IF NOT EXISTS idx_flink_job_status ON rf_flink_job(status);
CREATE INDEX IF NOT EXISTS idx_flink_job_cluster ON rf_flink_job(cluster_id);
CREATE INDEX IF NOT EXISTS idx_user_username ON rf_user(username);
CREATE INDEX IF NOT EXISTS idx_tenant_slug ON rf_tenant(tenant_slug);
CREATE INDEX IF NOT EXISTS idx_tenant_user_tenant ON rf_tenant_user(tenant_id);
CREATE INDEX IF NOT EXISTS idx_tenant_user_user ON rf_tenant_user(user_id);
CREATE INDEX IF NOT EXISTS idx_project_tenant ON rf_project(tenant_id);
CREATE INDEX IF NOT EXISTS idx_cluster_tenant ON rf_flink_cluster(tenant_id);
CREATE INDEX IF NOT EXISTS idx_job_tenant ON rf_flink_job(tenant_id);
CREATE INDEX IF NOT EXISTS idx_fluss_catalog_tenant ON rf_fluss_catalog(tenant_id);
CREATE INDEX IF NOT EXISTS idx_fluss_topic_namespace ON rf_fluss_topic(namespace_name);
CREATE INDEX IF NOT EXISTS idx_fluss_topic_tenant ON rf_fluss_topic(tenant_id);
CREATE INDEX IF NOT EXISTS idx_paimon_catalog_name ON rf_paimon_catalog(catalog_name);
CREATE INDEX IF NOT EXISTS idx_paimon_catalog_tenant ON rf_paimon_catalog(tenant_id);
CREATE INDEX IF NOT EXISTS idx_notification_channel_tenant ON rf_notification_channel(tenant_id);
