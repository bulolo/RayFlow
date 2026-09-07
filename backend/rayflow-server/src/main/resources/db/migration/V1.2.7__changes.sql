CREATE TABLE IF NOT EXISTS rf_server_connection (
    id                    BIGSERIAL PRIMARY KEY,
    connection_name       VARCHAR(128) NOT NULL,
    host                  VARCHAR(255) NOT NULL,
    port                  INT          NOT NULL DEFAULT 22,
    username              VARCHAR(128) NOT NULL,
    auth_type             VARCHAR(32)  NOT NULL DEFAULT 'PASSWORD',
    encrypted_password    TEXT,
    encrypted_private_key TEXT,
    encrypted_passphrase  TEXT,
    known_hosts           TEXT,
    description           VARCHAR(512),
    connection_status     VARCHAR(32)  NOT NULL DEFAULT 'UNTESTED',
    tenant_id             BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_at            TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted               INT          NOT NULL DEFAULT 0
);

CREATE UNIQUE INDEX IF NOT EXISTS uk_server_connection_tenant_name
    ON rf_server_connection(tenant_id, connection_name) WHERE deleted = 0;

ALTER TABLE rf_flink_job
    ADD COLUMN IF NOT EXISTS server_connection_id BIGINT REFERENCES rf_server_connection(id),
    ADD COLUMN IF NOT EXISTS shell_working_directory VARCHAR(1024);

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'rf_scheduler_workflow_node'
          AND column_name = 'flink_job_id'
    ) AND NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'rf_scheduler_workflow_node'
          AND column_name = 'job_id'
    ) THEN
        ALTER TABLE rf_scheduler_workflow_node RENAME COLUMN flink_job_id TO job_id;
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'rf_scheduler_node_execution'
          AND column_name = 'flink_job_id'
    ) AND NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'rf_scheduler_node_execution'
          AND column_name = 'job_id'
    ) THEN
        ALTER TABLE rf_scheduler_node_execution RENAME COLUMN flink_job_id TO job_id;
    END IF;

    IF EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'rf_scheduler_workflow_node'::regclass
          AND conname = 'rf_scheduler_workflow_node_flink_job_id_fkey'
    ) AND NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'rf_scheduler_workflow_node'::regclass
          AND conname = 'rf_scheduler_workflow_node_job_id_fkey'
    ) THEN
        ALTER TABLE rf_scheduler_workflow_node
            RENAME CONSTRAINT rf_scheduler_workflow_node_flink_job_id_fkey
            TO rf_scheduler_workflow_node_job_id_fkey;
    END IF;

    IF EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'rf_scheduler_node_execution'::regclass
          AND conname = 'rf_scheduler_node_execution_flink_job_id_fkey'
    ) AND NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'rf_scheduler_node_execution'::regclass
          AND conname = 'rf_scheduler_node_execution_job_id_fkey'
    ) THEN
        ALTER TABLE rf_scheduler_node_execution
            RENAME CONSTRAINT rf_scheduler_node_execution_flink_job_id_fkey
            TO rf_scheduler_node_execution_job_id_fkey;
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'rf_scheduler_workflow_node'
          AND column_name = 'working_directory'
    ) AND NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'rf_scheduler_workflow_node'
          AND column_name = 'shell_working_directory'
    ) THEN
        ALTER TABLE rf_scheduler_workflow_node RENAME COLUMN working_directory TO shell_working_directory;
    END IF;
END $$;

ALTER TABLE rf_scheduler_workflow_node
    ADD COLUMN IF NOT EXISTS node_type VARCHAR(32) NOT NULL DEFAULT 'FLINK',
    ADD COLUMN IF NOT EXISTS server_connection_id BIGINT REFERENCES rf_server_connection(id),
    ADD COLUMN IF NOT EXISTS shell_script TEXT,
    ADD COLUMN IF NOT EXISTS shell_working_directory VARCHAR(1024),
    ALTER COLUMN job_id DROP NOT NULL;

ALTER TABLE rf_scheduler_node_execution
    ADD COLUMN IF NOT EXISTS node_type VARCHAR(32) NOT NULL DEFAULT 'FLINK',
    ADD COLUMN IF NOT EXISTS server_connection_id BIGINT,
    ALTER COLUMN job_id DROP NOT NULL;

-- 1.2.7 尚未发布，统一升级历史工作流快照后即可移除应用层旧字段别名。
UPDATE rf_scheduler_workflow_version
SET snapshot_json = regexp_replace(
        regexp_replace(
            regexp_replace(
                regexp_replace(
                    regexp_replace(snapshot_json, '"flinkJobId"[[:space:]]*:', '"jobId":', 'g'),
                    '"workingDirectory"[[:space:]]*:', '"shellWorkingDirectory":', 'g'),
                '"flinkJobPublishStatus"[[:space:]]*:', '"jobPublishStatus":', 'g'),
            '"flinkJobLatestVersion"[[:space:]]*:', '"jobLatestVersion":', 'g'),
        '"flinkJobLatestVersionImagePublishStatus"[[:space:]]*:',
        '"jobLatestVersionImagePublishStatus":',
        'g')
WHERE snapshot_json ~ '"(flinkJobId|workingDirectory|flinkJobPublishStatus|flinkJobLatestVersion|flinkJobLatestVersionImagePublishStatus)"[[:space:]]*:';

-- 作业定义、执行和版本同时承载 Flink 与 Shell，使用通用表名。
DO $$
BEGIN
    IF to_regclass('rf_job') IS NULL AND to_regclass('rf_flink_job') IS NOT NULL THEN
        ALTER TABLE rf_flink_job RENAME TO rf_job;
    END IF;
    IF to_regclass('rf_job_execution') IS NULL AND to_regclass('rf_flink_job_execution') IS NOT NULL THEN
        ALTER TABLE rf_flink_job_execution RENAME TO rf_job_execution;
    END IF;
    IF to_regclass('rf_job_version') IS NULL AND to_regclass('rf_flink_job_version') IS NOT NULL THEN
        ALTER TABLE rf_flink_job_version RENAME TO rf_job_version;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rf_flink_job_pkey') THEN
        ALTER TABLE rf_job RENAME CONSTRAINT rf_flink_job_pkey TO rf_job_pkey;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rf_flink_job_alert_channel_id_fkey') THEN
        ALTER TABLE rf_job RENAME CONSTRAINT rf_flink_job_alert_channel_id_fkey TO rf_job_alert_channel_id_fkey;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rf_flink_job_cluster_id_fkey') THEN
        ALTER TABLE rf_job RENAME CONSTRAINT rf_flink_job_cluster_id_fkey TO rf_job_cluster_id_fkey;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rf_flink_job_server_connection_id_fkey') THEN
        ALTER TABLE rf_job RENAME CONSTRAINT rf_flink_job_server_connection_id_fkey TO rf_job_server_connection_id_fkey;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rf_flink_job_tenant_id_fkey') THEN
        ALTER TABLE rf_job RENAME CONSTRAINT rf_flink_job_tenant_id_fkey TO rf_job_tenant_id_fkey;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rf_flink_job_execution_pkey') THEN
        ALTER TABLE rf_job_execution RENAME CONSTRAINT rf_flink_job_execution_pkey TO rf_job_execution_pkey;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rf_flink_job_execution_job_id_fkey') THEN
        ALTER TABLE rf_job_execution RENAME CONSTRAINT rf_flink_job_execution_job_id_fkey TO rf_job_execution_job_id_fkey;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rf_flink_job_execution_tenant_id_fkey') THEN
        ALTER TABLE rf_job_execution RENAME CONSTRAINT rf_flink_job_execution_tenant_id_fkey TO rf_job_execution_tenant_id_fkey;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rf_flink_job_version_pkey') THEN
        ALTER TABLE rf_job_version RENAME CONSTRAINT rf_flink_job_version_pkey TO rf_job_version_pkey;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rf_flink_job_version_job_id_fkey') THEN
        ALTER TABLE rf_job_version RENAME CONSTRAINT rf_flink_job_version_job_id_fkey TO rf_job_version_job_id_fkey;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rf_flink_job_version_tenant_id_fkey') THEN
        ALTER TABLE rf_job_version RENAME CONSTRAINT rf_flink_job_version_tenant_id_fkey TO rf_job_version_tenant_id_fkey;
    END IF;

    IF to_regclass('idx_flink_job_status') IS NOT NULL THEN
        ALTER INDEX idx_flink_job_status RENAME TO idx_job_status;
    END IF;
    IF to_regclass('idx_flink_job_cluster') IS NOT NULL THEN
        ALTER INDEX idx_flink_job_cluster RENAME TO idx_job_cluster;
    END IF;
    IF to_regclass('idx_flink_job_alert_channel') IS NOT NULL THEN
        ALTER INDEX idx_flink_job_alert_channel RENAME TO idx_job_alert_channel;
    END IF;
    IF to_regclass('idx_flink_job_execution_job') IS NOT NULL THEN
        ALTER INDEX idx_flink_job_execution_job RENAME TO idx_job_execution_job;
    END IF;
    IF to_regclass('idx_flink_job_execution_cleanup') IS NOT NULL THEN
        ALTER INDEX idx_flink_job_execution_cleanup RENAME TO idx_job_execution_cleanup;
    END IF;
    IF to_regclass('idx_flink_job_version_job') IS NOT NULL THEN
        ALTER INDEX idx_flink_job_version_job RENAME TO idx_job_version_job;
    END IF;
    IF to_regclass('idx_flink_job_version_build_task') IS NOT NULL THEN
        ALTER INDEX idx_flink_job_version_build_task RENAME TO idx_job_version_build_task;
    END IF;
    IF to_regclass('uk_flink_job_version') IS NOT NULL THEN
        ALTER INDEX uk_flink_job_version RENAME TO uk_job_version;
    END IF;

    IF to_regclass('rf_flink_job_id_seq') IS NOT NULL THEN
        ALTER SEQUENCE rf_flink_job_id_seq RENAME TO rf_job_id_seq;
    END IF;
    IF to_regclass('rf_flink_job_execution_id_seq') IS NOT NULL THEN
        ALTER SEQUENCE rf_flink_job_execution_id_seq RENAME TO rf_job_execution_id_seq;
    END IF;
    IF to_regclass('rf_flink_job_version_id_seq') IS NOT NULL THEN
        ALTER SEQUENCE rf_flink_job_version_id_seq RENAME TO rf_job_version_id_seq;
    END IF;
END $$;
