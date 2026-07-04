-- ==============================================================================
-- RayFlow 0.0.3 scheduler workflow schema
-- ==============================================================================

CREATE TABLE IF NOT EXISTS rf_scheduler_workflow (
    id                  BIGSERIAL PRIMARY KEY,
    workflow_name       VARCHAR(256) NOT NULL,
    description         TEXT,
    cron                VARCHAR(128),
    period              VARCHAR(128),
    timezone            VARCHAR(64)  NOT NULL DEFAULT 'UTC',
    status              VARCHAR(32)  NOT NULL DEFAULT 'PAUSED',
    execution_mode      VARCHAR(32)  NOT NULL DEFAULT 'TOPOLOGY',
    failure_strategy    VARCHAR(32)  NOT NULL DEFAULT 'BLOCK_ALL',
    concurrent_policy   VARCHAR(32)  NOT NULL DEFAULT 'SERIAL_RUNS',
    alert_channel_id    BIGINT       REFERENCES rf_notification_channel(id),
    last_run_time       TIMESTAMP,
    next_run_time       TIMESTAMP,
    tenant_id           BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_by          BIGINT,
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             INT          NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rf_scheduler_workflow_node (
    id                  BIGSERIAL PRIMARY KEY,
    workflow_id         BIGINT       NOT NULL REFERENCES rf_scheduler_workflow(id),
    node_key            VARCHAR(64)  NOT NULL,
    flink_job_id        BIGINT       NOT NULL REFERENCES rf_flink_job(id),
    job_name            VARCHAR(256) NOT NULL,
    job_type            VARCHAR(32)  NOT NULL,
    max_retries         INT          NOT NULL DEFAULT 0,
    retry_interval      INT          NOT NULL DEFAULT 60,
    timeout_minutes     INT          NOT NULL DEFAULT 0,
    on_timeout          VARCHAR(32)  NOT NULL DEFAULT 'ALARM_ONLY',
    position_x          INT          NOT NULL DEFAULT 40,
    position_y          INT          NOT NULL DEFAULT 80,
    tenant_id           BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             INT          NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rf_scheduler_workflow_edge (
    id                  BIGSERIAL PRIMARY KEY,
    workflow_id         BIGINT       NOT NULL REFERENCES rf_scheduler_workflow(id),
    from_node_key       VARCHAR(64)  NOT NULL,
    to_node_key         VARCHAR(64)  NOT NULL,
    strategy            VARCHAR(32)  NOT NULL DEFAULT 'WAIT_SUCCESS',
    tenant_id           BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             INT          NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rf_scheduler_workflow_variable (
    id                  BIGSERIAL PRIMARY KEY,
    workflow_id         BIGINT       NOT NULL REFERENCES rf_scheduler_workflow(id),
    variable_key        VARCHAR(128) NOT NULL,
    variable_value      TEXT,
    tenant_id           BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             INT          NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rf_scheduler_workflow_version (
    id                  BIGSERIAL PRIMARY KEY,
    workflow_id         BIGINT       NOT NULL REFERENCES rf_scheduler_workflow(id),
    version_no          INT          NOT NULL,
    version_name        VARCHAR(32)  NOT NULL,
    snapshot_json       TEXT         NOT NULL,
    remark              TEXT,
    tenant_id           BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_by          BIGINT,
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             INT          NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rf_scheduler_execution (
    id                  BIGSERIAL PRIMARY KEY,
    workflow_id         BIGINT       NOT NULL REFERENCES rf_scheduler_workflow(id),
    version_id          BIGINT       REFERENCES rf_scheduler_workflow_version(id),
    trigger_type        VARCHAR(32)  NOT NULL DEFAULT 'MANUAL',
    status              VARCHAR(32)  NOT NULL DEFAULT 'CREATED',
    message             TEXT,
    started_at          TIMESTAMP,
    finished_at         TIMESTAMP,
    tenant_id           BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_by          BIGINT,
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             INT          NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rf_scheduler_node_execution (
    id                  BIGSERIAL PRIMARY KEY,
    execution_id        BIGINT       NOT NULL REFERENCES rf_scheduler_execution(id),
    workflow_id         BIGINT       NOT NULL REFERENCES rf_scheduler_workflow(id),
    node_key            VARCHAR(64)  NOT NULL,
    flink_job_id        BIGINT       NOT NULL REFERENCES rf_flink_job(id),
    flink_runtime_job_id VARCHAR(128),
    status              VARCHAR(32)  NOT NULL DEFAULT 'PENDING',
    retry_index         INT          NOT NULL DEFAULT 0,
    message             TEXT,
    started_at          TIMESTAMP,
    finished_at         TIMESTAMP,
    tenant_id           BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             INT          NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rf_scheduler_execution_log (
    id                  BIGSERIAL PRIMARY KEY,
    execution_id        BIGINT       NOT NULL REFERENCES rf_scheduler_execution(id),
    workflow_id         BIGINT       NOT NULL REFERENCES rf_scheduler_workflow(id),
    node_execution_id   BIGINT       REFERENCES rf_scheduler_node_execution(id),
    node_key            VARCHAR(64),
    level               VARCHAR(16)  NOT NULL DEFAULT 'INFO',
    event_type          VARCHAR(64)  NOT NULL,
    message             TEXT         NOT NULL,
    tenant_id           BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             INT          NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rf_model_provider_config (
    id                  BIGSERIAL PRIMARY KEY,
    provider            VARCHAR(32)  NOT NULL DEFAULT 'openai_compatible',
    base_url            VARCHAR(512) NOT NULL,
    api_key             VARCHAR(512),
    default_model       VARCHAR(128) NOT NULL,
    models              TEXT,
    enabled             INT          NOT NULL DEFAULT 0,
    tenant_id           BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             INT          NOT NULL DEFAULT 0
);

ALTER TABLE rf_model_provider_config
    ALTER COLUMN provider SET DEFAULT 'openai_compatible';

ALTER TABLE rf_flink_cluster
    ADD COLUMN IF NOT EXISTS deployment_mode VARCHAR(32) NOT NULL DEFAULT 'session',
    ADD COLUMN IF NOT EXISTS namespace_name VARCHAR(128),
    ADD COLUMN IF NOT EXISTS service_account VARCHAR(128),
    ADD COLUMN IF NOT EXISTS image VARCHAR(256),
    ADD COLUMN IF NOT EXISTS image_pull_policy VARCHAR(32),
    ADD COLUMN IF NOT EXISTS kube_config_ref VARCHAR(256),
    ADD COLUMN IF NOT EXISTS default_parallelism INT,
    ADD COLUMN IF NOT EXISTS checkpoint_dir VARCHAR(512),
    ADD COLUMN IF NOT EXISTS savepoint_dir VARCHAR(512);

ALTER TABLE rf_flink_job
    ADD COLUMN IF NOT EXISTS application_image VARCHAR(256),
    ADD COLUMN IF NOT EXISTS jar_uri VARCHAR(512),
    ADD COLUMN IF NOT EXISTS target_flink_version VARCHAR(32),
    ADD COLUMN IF NOT EXISTS dependency_refs TEXT;

CREATE TABLE IF NOT EXISTS rf_flink_jar_resource (
    id                       BIGSERIAL PRIMARY KEY,
    resource_name            VARCHAR(128) NOT NULL,
    resource_version         VARCHAR(64)  NOT NULL DEFAULT '1.0.0',
    purpose                  VARCHAR(128),
    compatible_flink_version VARCHAR(64)  NOT NULL DEFAULT '2.x',
    storage_type             VARCHAR(32)  NOT NULL DEFAULT 'LOCAL',
    storage_uri              VARCHAR(512) NOT NULL,
    binding_scope            VARCHAR(32)  NOT NULL DEFAULT 'JOB',
    bound_runtime_id         BIGINT,
    checksum                 VARCHAR(128),
    status                   VARCHAR(32)  NOT NULL DEFAULT 'ACTIVE',
    description              TEXT,
    tenant_id                BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_at               TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at               TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted                  INT          NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_scheduler_workflow_tenant ON rf_scheduler_workflow(tenant_id);
CREATE INDEX IF NOT EXISTS idx_scheduler_workflow_status ON rf_scheduler_workflow(status);
CREATE INDEX IF NOT EXISTS idx_scheduler_node_workflow ON rf_scheduler_workflow_node(workflow_id);
CREATE INDEX IF NOT EXISTS idx_scheduler_edge_workflow ON rf_scheduler_workflow_edge(workflow_id);
CREATE INDEX IF NOT EXISTS idx_scheduler_variable_workflow ON rf_scheduler_workflow_variable(workflow_id);
CREATE INDEX IF NOT EXISTS idx_scheduler_version_workflow ON rf_scheduler_workflow_version(workflow_id);
CREATE INDEX IF NOT EXISTS idx_scheduler_execution_workflow ON rf_scheduler_execution(workflow_id);
CREATE INDEX IF NOT EXISTS idx_scheduler_execution_tenant ON rf_scheduler_execution(tenant_id);
CREATE INDEX IF NOT EXISTS idx_scheduler_execution_log_execution ON rf_scheduler_execution_log(execution_id, id);
CREATE INDEX IF NOT EXISTS idx_scheduler_execution_log_tenant ON rf_scheduler_execution_log(tenant_id);
CREATE INDEX IF NOT EXISTS idx_model_provider_tenant ON rf_model_provider_config(tenant_id);
CREATE INDEX IF NOT EXISTS idx_flink_jar_resource_tenant ON rf_flink_jar_resource(tenant_id);
CREATE INDEX IF NOT EXISTS idx_flink_jar_resource_runtime ON rf_flink_jar_resource(bound_runtime_id);
CREATE UNIQUE INDEX IF NOT EXISTS uk_scheduler_node_key ON rf_scheduler_workflow_node(workflow_id, node_key) WHERE deleted = 0;
CREATE UNIQUE INDEX IF NOT EXISTS uk_scheduler_edge ON rf_scheduler_workflow_edge(workflow_id, from_node_key, to_node_key) WHERE deleted = 0;
CREATE UNIQUE INDEX IF NOT EXISTS uk_scheduler_variable ON rf_scheduler_workflow_variable(workflow_id, variable_key) WHERE deleted = 0;
CREATE UNIQUE INDEX IF NOT EXISTS uk_scheduler_version ON rf_scheduler_workflow_version(workflow_id, version_no) WHERE deleted = 0;
CREATE UNIQUE INDEX IF NOT EXISTS uk_model_provider_tenant ON rf_model_provider_config(tenant_id) WHERE deleted = 0;
CREATE UNIQUE INDEX IF NOT EXISTS uk_flink_jar_resource_name_version ON rf_flink_jar_resource(tenant_id, resource_name, resource_version) WHERE deleted = 0;
