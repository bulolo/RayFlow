CREATE TABLE IF NOT EXISTS rf_tenant (
    id BIGSERIAL PRIMARY KEY,
    tenant_name VARCHAR(128) NOT NULL,
    tenant_slug VARCHAR(64) NOT NULL UNIQUE,
    status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
    description TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted INT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rf_tenant_user (
    id BIGSERIAL PRIMARY KEY,
    tenant_id BIGINT NOT NULL REFERENCES rf_tenant(id),
    user_id BIGINT NOT NULL REFERENCES rf_user(id),
    tenant_role VARCHAR(32) NOT NULL DEFAULT 'USER',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted INT NOT NULL DEFAULT 0,
    CONSTRAINT uk_tenant_user UNIQUE (tenant_id, user_id)
);

INSERT INTO rf_tenant (id, tenant_name, tenant_slug, status, description)
VALUES (1, '默认组织', 'default', 'ACTIVE', '系统初始化默认组织')
ON CONFLICT (id) DO NOTHING;

SELECT setval(pg_get_serial_sequence('rf_tenant', 'id'), GREATEST((SELECT COALESCE(MAX(id), 1) FROM rf_tenant), 1), true);

ALTER TABLE rf_project ADD COLUMN IF NOT EXISTS tenant_id BIGINT;
ALTER TABLE rf_flink_cluster ADD COLUMN IF NOT EXISTS tenant_id BIGINT;
ALTER TABLE rf_flink_job ADD COLUMN IF NOT EXISTS tenant_id BIGINT;
ALTER TABLE rf_fluss_catalog ADD COLUMN IF NOT EXISTS tenant_id BIGINT;
ALTER TABLE rf_fluss_topic ADD COLUMN IF NOT EXISTS tenant_id BIGINT;
ALTER TABLE rf_paimon_catalog ADD COLUMN IF NOT EXISTS tenant_id BIGINT;

UPDATE rf_project SET tenant_id = 1 WHERE tenant_id IS NULL;
UPDATE rf_flink_cluster SET tenant_id = 1 WHERE tenant_id IS NULL;
UPDATE rf_flink_job SET tenant_id = 1 WHERE tenant_id IS NULL;
UPDATE rf_fluss_catalog SET tenant_id = 1 WHERE tenant_id IS NULL;
UPDATE rf_fluss_topic SET tenant_id = 1 WHERE tenant_id IS NULL;
UPDATE rf_paimon_catalog SET tenant_id = 1 WHERE tenant_id IS NULL;

ALTER TABLE rf_project ALTER COLUMN tenant_id SET NOT NULL;
ALTER TABLE rf_flink_cluster ALTER COLUMN tenant_id SET NOT NULL;
ALTER TABLE rf_flink_job ALTER COLUMN tenant_id SET NOT NULL;
ALTER TABLE rf_fluss_catalog ALTER COLUMN tenant_id SET NOT NULL;
ALTER TABLE rf_fluss_topic ALTER COLUMN tenant_id SET NOT NULL;
ALTER TABLE rf_paimon_catalog ALTER COLUMN tenant_id SET NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_project_tenant') THEN
        ALTER TABLE rf_project ADD CONSTRAINT fk_project_tenant FOREIGN KEY (tenant_id) REFERENCES rf_tenant(id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_cluster_tenant') THEN
        ALTER TABLE rf_flink_cluster ADD CONSTRAINT fk_cluster_tenant FOREIGN KEY (tenant_id) REFERENCES rf_tenant(id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_job_tenant') THEN
        ALTER TABLE rf_flink_job ADD CONSTRAINT fk_job_tenant FOREIGN KEY (tenant_id) REFERENCES rf_tenant(id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_fluss_catalog_tenant') THEN
        ALTER TABLE rf_fluss_catalog ADD CONSTRAINT fk_fluss_catalog_tenant FOREIGN KEY (tenant_id) REFERENCES rf_tenant(id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_fluss_topic_tenant') THEN
        ALTER TABLE rf_fluss_topic ADD CONSTRAINT fk_fluss_topic_tenant FOREIGN KEY (tenant_id) REFERENCES rf_tenant(id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_paimon_catalog_tenant') THEN
        ALTER TABLE rf_paimon_catalog ADD CONSTRAINT fk_paimon_catalog_tenant FOREIGN KEY (tenant_id) REFERENCES rf_tenant(id);
    END IF;
END $$;

INSERT INTO rf_tenant_user (tenant_id, user_id, tenant_role)
SELECT 1, u.id, CASE WHEN UPPER(u.role) = 'ADMIN' THEN 'ADMIN' ELSE 'USER' END
FROM rf_user u
WHERE u.deleted = 0
ON CONFLICT (tenant_id, user_id) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_tenant_slug ON rf_tenant(tenant_slug);
CREATE INDEX IF NOT EXISTS idx_tenant_user_tenant ON rf_tenant_user(tenant_id);
CREATE INDEX IF NOT EXISTS idx_tenant_user_user ON rf_tenant_user(user_id);
CREATE INDEX IF NOT EXISTS idx_project_tenant ON rf_project(tenant_id);
CREATE INDEX IF NOT EXISTS idx_cluster_tenant ON rf_flink_cluster(tenant_id);
CREATE INDEX IF NOT EXISTS idx_job_tenant ON rf_flink_job(tenant_id);
CREATE INDEX IF NOT EXISTS idx_fluss_catalog_tenant ON rf_fluss_catalog(tenant_id);
CREATE INDEX IF NOT EXISTS idx_fluss_topic_tenant ON rf_fluss_topic(tenant_id);
CREATE INDEX IF NOT EXISTS idx_paimon_catalog_tenant ON rf_paimon_catalog(tenant_id);
