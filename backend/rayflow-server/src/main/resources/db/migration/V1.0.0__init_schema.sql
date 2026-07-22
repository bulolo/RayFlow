-- ==============================================================================
-- RayFlow initial schema
-- ==============================================================================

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

CREATE TABLE IF NOT EXISTS rf_tenant (
    id              BIGSERIAL PRIMARY KEY,
    tenant_name     VARCHAR(128) NOT NULL,
    tenant_slug     VARCHAR(64)  NOT NULL UNIQUE,
    status          VARCHAR(32)  NOT NULL DEFAULT 'ACTIVE',
    description     TEXT,
    default_parallelism INT      NOT NULL DEFAULT 1,
    savepoint_retention INT      NOT NULL DEFAULT 5,
    job_version_retention INT    NOT NULL DEFAULT 5,
    job_execution_retention INT  NOT NULL DEFAULT 10,
    created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted         INT          NOT NULL DEFAULT 0
);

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

CREATE TABLE IF NOT EXISTS rf_notification_record (
    id              BIGSERIAL PRIMARY KEY,
    title           VARCHAR(256) NOT NULL,
    content         TEXT,
    channel_id      BIGINT       REFERENCES rf_notification_channel(id),
    channel_name    VARCHAR(128),
    channel_type    VARCHAR(32)  NOT NULL DEFAULT 'inapp',
    source_type     VARCHAR(32),
    source_id       BIGINT,
    source_name     VARCHAR(256),
    delivery_status VARCHAR(32)  NOT NULL DEFAULT 'SUCCESS',
    delivery_error  TEXT,
    read_at         TIMESTAMP,
    tenant_id       BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted         INT          NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rf_platform_settings (
    id                  INTEGER PRIMARY KEY DEFAULT 1,
    platform_name       VARCHAR(128) NOT NULL DEFAULT 'RayFlow',
    platform_tagline    VARCHAR(256) NOT NULL DEFAULT '数据开发治理平台',
    logo_url            VARCHAR(1024) NOT NULL DEFAULT '',
    hide_open_source_info BOOLEAN   NOT NULL DEFAULT FALSE,
    buildkit_image      VARCHAR(512) NOT NULL DEFAULT '192.168.103.162:8088/rayflow/buildkit:buildx-stable-1',
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_rf_platform_settings_singleton CHECK (id = 1)
);

CREATE TABLE IF NOT EXISTS rf_flink_cluster (
    id                  BIGSERIAL PRIMARY KEY,
    cluster_name        VARCHAR(128) NOT NULL,
    cluster_type        VARCHAR(32)  NOT NULL DEFAULT 'standalone',
    deployment_mode     VARCHAR(32)  NOT NULL DEFAULT 'session',
    address             VARCHAR(256),
    gateway_address     VARCHAR(256),
    gateway_status      VARCHAR(32)  NOT NULL DEFAULT 'NOT_CONFIGURED',
    status              VARCHAR(32)  NOT NULL DEFAULT 'RUNNING',
    flink_version       VARCHAR(32),
    namespace_name      VARCHAR(128),
    service_account     VARCHAR(128),
    image               VARCHAR(256),
    image_pull_policy   VARCHAR(32),
    service_exposure_type VARCHAR(32),
    kube_config_ref     TEXT,
    pod_template         TEXT,
    default_parallelism INT,
    default_job_manager_memory VARCHAR(64),
    default_job_manager_cpu NUMERIC(10, 3),
    default_task_manager_memory VARCHAR(64),
    default_task_manager_cpu NUMERIC(10, 3),
    default_task_slots INT,
    checkpoint_dir      VARCHAR(512),
    savepoint_dir       VARCHAR(512),
    jar_baseline        VARCHAR(32)  NOT NULL DEFAULT 'UNKNOWN',
    cluster_scope       VARCHAR(32)  NOT NULL DEFAULT 'TENANT',
    description         TEXT,
    tenant_id           BIGINT       REFERENCES rf_tenant(id),
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             INT          NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rf_flink_job (
    id                    BIGSERIAL PRIMARY KEY,
    job_name              VARCHAR(256) NOT NULL,
    job_group             VARCHAR(128),
    job_type              VARCHAR(32)  NOT NULL DEFAULT 'JAR',
    runtime_mode          VARCHAR(32)  DEFAULT 'STREAMING',
    submit_type           VARCHAR(32)  NOT NULL DEFAULT 'REST',
    execution_mode        VARCHAR(64)  NOT NULL DEFAULT 'standalone',
    cluster_id            BIGINT       REFERENCES rf_flink_cluster(id),
    current_execution_id  BIGINT,
    flink_job_id          VARCHAR(64),
    status                VARCHAR(32)  NOT NULL DEFAULT 'CREATED',
    publish_status        VARCHAR(32)  NOT NULL DEFAULT 'UNPUBLISHED',
    content               TEXT,
    main_class            VARCHAR(512),
    args                  TEXT,
    flink_config          TEXT,
    parallelism           INT          DEFAULT 1,
    savepoint_path        VARCHAR(512),
    job_manager_memory    VARCHAR(64),
    job_manager_cpu       NUMERIC(10, 3),
    task_manager_memory   VARCHAR(64),
    task_manager_cpu      NUMERIC(10, 3),
    task_slots            INT,
    application_image     VARCHAR(256),
    jar_uri               VARCHAR(512),
    dependency_refs       TEXT,
    alert_channel_id      BIGINT       REFERENCES rf_notification_channel(id),
    alert_rule            VARCHAR(128) NOT NULL DEFAULT 'FAILED',
    description           TEXT,
    doc_url               VARCHAR(1024),
    job_tags              VARCHAR(512),
    tenant_id             BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_by            BIGINT,
    created_at            TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted               INT          NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rf_flink_job_execution (
    id              BIGSERIAL PRIMARY KEY,
    job_id          BIGINT       NOT NULL REFERENCES rf_flink_job(id) ON DELETE CASCADE,
    version_id      BIGINT,
    version_name    VARCHAR(32),
    flink_job_id    VARCHAR(128),
    status          VARCHAR(64)  NOT NULL DEFAULT 'CREATED',
    submit_payload  TEXT,
    error_log       TEXT,
    start_time      TIMESTAMP,
    end_time        TIMESTAMP,
    duration        BIGINT,
    tenant_id       BIGINT       NOT NULL REFERENCES rf_tenant(id),
    runtime_cluster_id BIGINT,
    operator_status_snapshot TEXT,
    cleanup_status VARCHAR(32) NOT NULL DEFAULT 'NOT_REQUIRED',
    cleanup_after TIMESTAMP,
    cleanup_attempts INT NOT NULL DEFAULT 0,
    cleanup_claimed_at TIMESTAMP,
    cleanup_completed_at TIMESTAMP,
    cleanup_error TEXT,
    created_by      BIGINT,
    created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted         INT          NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_flink_job_execution_job
    ON rf_flink_job_execution(job_id, created_at DESC)
    WHERE deleted = 0;

CREATE INDEX IF NOT EXISTS idx_flink_job_execution_cleanup
    ON rf_flink_job_execution(cleanup_status, cleanup_after)
    WHERE deleted = 0
      AND cleanup_status IN ('PENDING', 'FAILED', 'CLEANING');

CREATE TABLE IF NOT EXISTS rf_flink_job_version (
    id              BIGSERIAL PRIMARY KEY,
    job_id          BIGINT       NOT NULL REFERENCES rf_flink_job(id) ON DELETE CASCADE,
    version_no      INT          NOT NULL,
    version_name    VARCHAR(32)  NOT NULL,
    snapshot_json   TEXT         NOT NULL,
    remark          TEXT,
    image_uri       VARCHAR(512),
    image_digest    VARCHAR(512),
    image_publish_status VARCHAR(32),
    image_publish_log TEXT,
    image_build_task_id VARCHAR(128),
    tenant_id       BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_by      BIGINT,
    created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted         INT          NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_flink_job_version_job
    ON rf_flink_job_version(job_id, version_no DESC)
    WHERE deleted = 0;

CREATE TABLE IF NOT EXISTS rf_flink_savepoint (
    id                  BIGSERIAL PRIMARY KEY,
    job_id              BIGINT       NOT NULL REFERENCES rf_flink_job(id),
    job_name            VARCHAR(256) NOT NULL,
    flink_job_id        VARCHAR(64)  NOT NULL,
    request_id          VARCHAR(128),
    location            VARCHAR(512),
    target_directory    VARCHAR(512),
    cancel_job          BOOLEAN      NOT NULL DEFAULT FALSE,
    status              VARCHAR(32)  NOT NULL DEFAULT 'TRIGGERED',
    trigger_message     TEXT,
    tenant_id           BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             INT          NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_flink_savepoint_job
    ON rf_flink_savepoint(job_id, created_at DESC)
    WHERE deleted = 0;

CREATE TABLE IF NOT EXISTS rf_fluss_cluster (
    id                  BIGSERIAL PRIMARY KEY,
    cluster_name        VARCHAR(128) NOT NULL,
    bootstrap_servers   VARCHAR(512) NOT NULL,
    default_database    VARCHAR(128) NOT NULL DEFAULT 'default',
    status              VARCHAR(32)  NOT NULL DEFAULT 'ACTIVE',
    description         TEXT,
    tenant_id           BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             INT          NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rf_fluss_topic (
    id                  BIGSERIAL PRIMARY KEY,
    cluster_id          BIGINT       NOT NULL REFERENCES rf_fluss_cluster(id),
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

CREATE TABLE IF NOT EXISTS rf_starrocks_connection (
    id                  BIGSERIAL PRIMARY KEY,
    connection_name     VARCHAR(128) NOT NULL,
    fe_address          VARCHAR(256) NOT NULL,
    query_port          INT          NOT NULL DEFAULT 9030,
    username            VARCHAR(128) NOT NULL,
    password            VARCHAR(256),
    default_database    VARCHAR(128) NOT NULL DEFAULT 'default',
    status              VARCHAR(32)  NOT NULL DEFAULT 'ACTIVE',
    description         TEXT,
    tenant_id           BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             INT          NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rf_starrocks_deployment_job (
    id                  BIGSERIAL PRIMARY KEY,
    job_name            VARCHAR(128) NOT NULL,
    group_name          VARCHAR(64),
    sort_order          INT          NOT NULL DEFAULT 100,
    object_type         VARCHAR(32)  NOT NULL DEFAULT 'MATERIALIZED_VIEW',
    database_name       VARCHAR(128) NOT NULL DEFAULT 'scm',
    sql_content         TEXT         NOT NULL,
    status              VARCHAR(32)  NOT NULL DEFAULT 'ACTIVE',
    description         TEXT,
    tenant_id           BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             INT          NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rf_starrocks_deployment_record (
    id                  BIGSERIAL PRIMARY KEY,
    job_id              BIGINT       NOT NULL REFERENCES rf_starrocks_deployment_job(id),
    connection_id       BIGINT       NOT NULL REFERENCES rf_starrocks_connection(id),
    object_name         VARCHAR(128) NOT NULL,
    deployment_status   VARCHAR(32)  NOT NULL DEFAULT 'DRAFT',
    last_error          TEXT,
    deployed_at         TIMESTAMP,
    checked_at          TIMESTAMP,
    tenant_id           BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             INT          NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rf_variable (
    id              BIGSERIAL PRIMARY KEY,
    variable_name   VARCHAR(128) NOT NULL,
    variable_value  TEXT,
    description     VARCHAR(512),
    tenant_id       BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted         INT          NOT NULL DEFAULT 0
);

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
    alert_rule          VARCHAR(128) NOT NULL DEFAULT 'FAILED,CANCELED,TRIGGER_FAILED,SUCCESS',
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
    execution_enabled   BOOLEAN      NOT NULL DEFAULT TRUE,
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
    owner_instance_id   VARCHAR(128),
    heartbeat_at        TIMESTAMP,
    tenant_id           BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_by          BIGINT,
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             INT          NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rf_scheduler_node_execution (
    id                    BIGSERIAL PRIMARY KEY,
    execution_id          BIGINT       NOT NULL REFERENCES rf_scheduler_execution(id),
    workflow_id           BIGINT       NOT NULL REFERENCES rf_scheduler_workflow(id),
    node_key              VARCHAR(64)  NOT NULL,
    flink_job_id          BIGINT       NOT NULL REFERENCES rf_flink_job(id),
    flink_runtime_job_id  VARCHAR(128),
    status                VARCHAR(32)  NOT NULL DEFAULT 'PENDING',
    retry_index           INT          NOT NULL DEFAULT 0,
    message               TEXT,
    started_at            TIMESTAMP,
    finished_at           TIMESTAMP,
    tenant_id             BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_at            TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted               INT          NOT NULL DEFAULT 0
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

CREATE TABLE IF NOT EXISTS rf_image_registry_config (
    id             BIGSERIAL PRIMARY KEY,
    registry_url   VARCHAR(512) NOT NULL,
    namespace_name VARCHAR(128),
    username       VARCHAR(256),
    password       VARCHAR(512),
    enabled        INT          NOT NULL DEFAULT 0,
    tenant_id      BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted        INT          NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rf_flink_jar_resource (
    id                       BIGSERIAL PRIMARY KEY,
    resource_name            VARCHAR(128) NOT NULL,
    resource_version         VARCHAR(64)  NOT NULL DEFAULT '1.0.0',
    compatible_flink_version VARCHAR(64)  NOT NULL DEFAULT '2.x',
    storage_uri              VARCHAR(512) NOT NULL,
    checksum                 VARCHAR(128),
    status                   VARCHAR(32)  NOT NULL DEFAULT 'ACTIVE',
    resource_scope           VARCHAR(32)  NOT NULL DEFAULT 'TENANT',
    load_target              VARCHAR(32)  NOT NULL DEFAULT 'USER_LIB',
    plugin_directory         VARCHAR(128),
    tenant_id                BIGINT       REFERENCES rf_tenant(id),
    created_at               TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at               TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted                  INT          NOT NULL DEFAULT 0,
    CONSTRAINT ck_flink_jar_resource_load_target
        CHECK (load_target IN ('USER_LIB', 'FLINK_LIB', 'PLUGIN'))
);

CREATE TABLE IF NOT EXISTS rf_flink_job_template (
    id                  BIGSERIAL PRIMARY KEY,
    template_name       VARCHAR(128) NOT NULL,
    template_category   VARCHAR(64)  NOT NULL,
    description         VARCHAR(512),
    job_tags            VARCHAR(512),
    content             TEXT         NOT NULL,
    sort_order          INT          NOT NULL DEFAULT 100,
    status              VARCHAR(32)  NOT NULL DEFAULT 'ACTIVE',
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             INT          NOT NULL DEFAULT 0
);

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

CREATE TABLE IF NOT EXISTS rf_debezium_cdc_job (
    id                  BIGSERIAL PRIMARY KEY,
    job_name            VARCHAR(128) NOT NULL,
    connector_class     VARCHAR(256) NOT NULL,
    config              TEXT         NOT NULL,
    status              VARCHAR(32)  NOT NULL DEFAULT 'ACTIVE',
    description         TEXT,
    tenant_id           BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             INT          NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rf_debezium_cdc_job_deployment (
    id                  BIGSERIAL PRIMARY KEY,
    job_id              BIGINT       NOT NULL REFERENCES rf_debezium_cdc_job(id),
    connector_id        BIGINT       NOT NULL REFERENCES rf_debezium_connector(id),
    remote_name         VARCHAR(128) NOT NULL,
    deployment_status   VARCHAR(32)  NOT NULL DEFAULT 'DEPLOYED',
    remote_state        VARCHAR(32),
    last_error          TEXT,
    deployed_at         TIMESTAMP,
    tenant_id           BIGINT       NOT NULL REFERENCES rf_tenant(id),
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             INT          NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_user_username ON rf_user(username);
CREATE INDEX IF NOT EXISTS idx_tenant_slug ON rf_tenant(tenant_slug);
CREATE INDEX IF NOT EXISTS idx_tenant_user_tenant ON rf_tenant_user(tenant_id);
CREATE INDEX IF NOT EXISTS idx_tenant_user_user ON rf_tenant_user(user_id);
CREATE INDEX IF NOT EXISTS idx_cluster_tenant ON rf_flink_cluster(tenant_id);
CREATE INDEX IF NOT EXISTS idx_flink_job_status ON rf_flink_job(status);
CREATE INDEX IF NOT EXISTS idx_flink_job_cluster ON rf_flink_job(cluster_id);
CREATE INDEX IF NOT EXISTS idx_flink_job_alert_channel ON rf_flink_job(alert_channel_id);
CREATE INDEX IF NOT EXISTS idx_job_tenant ON rf_flink_job(tenant_id);
CREATE INDEX IF NOT EXISTS idx_fluss_cluster_tenant ON rf_fluss_cluster(tenant_id);
CREATE INDEX IF NOT EXISTS idx_fluss_topic_namespace ON rf_fluss_topic(namespace_name);
CREATE INDEX IF NOT EXISTS idx_fluss_topic_tenant ON rf_fluss_topic(tenant_id);
CREATE INDEX IF NOT EXISTS idx_paimon_catalog_name ON rf_paimon_catalog(catalog_name);
CREATE INDEX IF NOT EXISTS idx_starrocks_deployment_job_tenant ON rf_starrocks_deployment_job(tenant_id);
CREATE INDEX IF NOT EXISTS idx_starrocks_deployment_job_group ON rf_starrocks_deployment_job(group_name);
CREATE INDEX IF NOT EXISTS idx_starrocks_deployment_record_tenant ON rf_starrocks_deployment_record(tenant_id);
CREATE INDEX IF NOT EXISTS idx_starrocks_deployment_record_job ON rf_starrocks_deployment_record(job_id);
CREATE INDEX IF NOT EXISTS idx_starrocks_deployment_record_connection ON rf_starrocks_deployment_record(connection_id);
CREATE INDEX IF NOT EXISTS idx_notification_channel_tenant ON rf_notification_channel(tenant_id);
CREATE INDEX IF NOT EXISTS idx_notification_record_tenant ON rf_notification_record(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notification_record_source
    ON rf_notification_record(tenant_id, source_type, source_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_variable_tenant ON rf_variable(tenant_id);
CREATE INDEX IF NOT EXISTS idx_scheduler_workflow_tenant ON rf_scheduler_workflow(tenant_id);
CREATE INDEX IF NOT EXISTS idx_scheduler_workflow_status ON rf_scheduler_workflow(status);
CREATE INDEX IF NOT EXISTS idx_scheduler_workflow_schedule_due
    ON rf_scheduler_workflow(status, next_run_time)
    WHERE deleted = 0 AND cron IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_scheduler_node_workflow ON rf_scheduler_workflow_node(workflow_id);
CREATE INDEX IF NOT EXISTS idx_scheduler_edge_workflow ON rf_scheduler_workflow_edge(workflow_id);
CREATE INDEX IF NOT EXISTS idx_scheduler_variable_workflow ON rf_scheduler_workflow_variable(workflow_id);
CREATE INDEX IF NOT EXISTS idx_scheduler_version_workflow ON rf_scheduler_workflow_version(workflow_id);
CREATE INDEX IF NOT EXISTS idx_scheduler_execution_workflow ON rf_scheduler_execution(workflow_id);
CREATE INDEX IF NOT EXISTS idx_scheduler_execution_tenant ON rf_scheduler_execution(tenant_id);
CREATE INDEX IF NOT EXISTS idx_scheduler_execution_log_execution ON rf_scheduler_execution_log(execution_id, id);
CREATE INDEX IF NOT EXISTS idx_scheduler_execution_log_tenant ON rf_scheduler_execution_log(tenant_id);
CREATE INDEX IF NOT EXISTS idx_model_provider_tenant ON rf_model_provider_config(tenant_id);
CREATE INDEX IF NOT EXISTS idx_image_registry_tenant ON rf_image_registry_config(tenant_id);
CREATE INDEX IF NOT EXISTS idx_flink_jar_resource_tenant ON rf_flink_jar_resource(tenant_id);
CREATE INDEX IF NOT EXISTS idx_flink_jar_resource_scope ON rf_flink_jar_resource(resource_scope);
CREATE INDEX IF NOT EXISTS idx_flink_job_template_status
    ON rf_flink_job_template(status, template_category, sort_order)
    WHERE deleted = 0;
CREATE INDEX IF NOT EXISTS idx_debezium_connector_tenant ON rf_debezium_connector(tenant_id);
CREATE INDEX IF NOT EXISTS idx_debezium_cdc_job_tenant ON rf_debezium_cdc_job(tenant_id);
CREATE INDEX IF NOT EXISTS idx_debezium_cdc_job_deployment_tenant
    ON rf_debezium_cdc_job_deployment(tenant_id);
CREATE INDEX IF NOT EXISTS idx_debezium_cdc_job_deployment_job
    ON rf_debezium_cdc_job_deployment(job_id);
CREATE INDEX IF NOT EXISTS idx_debezium_cdc_job_deployment_connector
    ON rf_debezium_cdc_job_deployment(connector_id);
CREATE INDEX IF NOT EXISTS idx_flink_job_version_build_task
    ON rf_flink_job_version(image_build_task_id)
    WHERE image_build_task_id IS NOT NULL AND deleted = 0;

CREATE UNIQUE INDEX IF NOT EXISTS uk_variable_tenant_name ON rf_variable(tenant_id, variable_name) WHERE deleted = 0;
CREATE UNIQUE INDEX IF NOT EXISTS uk_paimon_catalog_tenant_name ON rf_paimon_catalog(tenant_id, catalog_name) WHERE deleted = 0;
CREATE UNIQUE INDEX IF NOT EXISTS uk_starrocks_connection_tenant_name ON rf_starrocks_connection(tenant_id, connection_name) WHERE deleted = 0;
CREATE UNIQUE INDEX IF NOT EXISTS uk_starrocks_deployment_job_tenant_name
    ON rf_starrocks_deployment_job(tenant_id, job_name)
    WHERE deleted = 0;
CREATE UNIQUE INDEX IF NOT EXISTS uk_starrocks_deployment_record_target
    ON rf_starrocks_deployment_record(tenant_id, job_id, connection_id)
    WHERE deleted = 0;
CREATE UNIQUE INDEX IF NOT EXISTS uk_scheduler_node_key ON rf_scheduler_workflow_node(workflow_id, node_key) WHERE deleted = 0;
CREATE UNIQUE INDEX IF NOT EXISTS uk_scheduler_edge ON rf_scheduler_workflow_edge(workflow_id, from_node_key, to_node_key) WHERE deleted = 0;
CREATE UNIQUE INDEX IF NOT EXISTS uk_scheduler_variable ON rf_scheduler_workflow_variable(workflow_id, variable_key) WHERE deleted = 0;
CREATE UNIQUE INDEX IF NOT EXISTS uk_scheduler_version ON rf_scheduler_workflow_version(workflow_id, version_no) WHERE deleted = 0;
CREATE UNIQUE INDEX IF NOT EXISTS uk_flink_job_version ON rf_flink_job_version(job_id, version_no) WHERE deleted = 0;
CREATE UNIQUE INDEX IF NOT EXISTS uk_model_provider_tenant ON rf_model_provider_config(tenant_id) WHERE deleted = 0;
CREATE UNIQUE INDEX IF NOT EXISTS uk_image_registry_tenant ON rf_image_registry_config(tenant_id) WHERE deleted = 0;
CREATE UNIQUE INDEX IF NOT EXISTS uk_flink_jar_resource_platform_name_version
    ON rf_flink_jar_resource(resource_name, resource_version)
    WHERE deleted = 0 AND resource_scope = 'PLATFORM';
CREATE UNIQUE INDEX IF NOT EXISTS uk_flink_jar_resource_tenant_name_version
    ON rf_flink_jar_resource(tenant_id, resource_name, resource_version)
    WHERE deleted = 0 AND resource_scope = 'TENANT';
CREATE UNIQUE INDEX IF NOT EXISTS uk_flink_job_template_category_name
    ON rf_flink_job_template(template_category, template_name)
    WHERE deleted = 0;
CREATE UNIQUE INDEX IF NOT EXISTS uk_debezium_connector_tenant_name
    ON rf_debezium_connector(tenant_id, connector_name)
    WHERE deleted = 0;
CREATE UNIQUE INDEX IF NOT EXISTS uk_debezium_cdc_job_tenant_name
    ON rf_debezium_cdc_job(tenant_id, job_name)
    WHERE deleted = 0;
CREATE UNIQUE INDEX IF NOT EXISTS uk_debezium_cdc_job_deployment_target
    ON rf_debezium_cdc_job_deployment(tenant_id, job_id, connector_id)
    WHERE deleted = 0;

INSERT INTO rf_platform_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO rf_flink_job_template (
    template_name,
    template_category,
    description,
    job_tags,
    content,
    sort_order,
    status
)
SELECT
    seed.template_name,
    seed.template_category,
    seed.description,
    seed.job_tags,
    seed.content,
    seed.sort_order,
    seed.status
FROM (
    VALUES
    (
        'Datagen 到 Print',
        '基础演示',
        '使用内置 datagen 生成用户事件并输出到 print，适合验证 SQL 作业链路。',
        'datagen,print,streaming',
        $sql$CREATE TEMPORARY TABLE source_user_events (
  user_id BIGINT,
  event_type STRING,
  amount DECIMAL(10, 2),
  event_time AS PROCTIME()
) WITH (
  'connector' = 'datagen',
  'rows-per-second' = '5',
  'fields.user_id.kind' = 'sequence',
  'fields.user_id.start' = '1',
  'fields.user_id.end' = '1000',
  'fields.event_type.length' = '8'
);

CREATE TEMPORARY TABLE sink_print (
  user_id BIGINT,
  event_type STRING,
  amount DECIMAL(10, 2)
) WITH (
  'connector' = 'print'
);

INSERT INTO sink_print
SELECT user_id, event_type, amount
FROM source_user_events;$sql$,
        10,
        'ACTIVE'
    ),
    (
        'Datagen 字段投影',
        '基础演示',
        '演示字段选择、别名和简单表达式，使用内置 datagen 与 print。',
        'datagen,projection,print',
        $sql$CREATE TEMPORARY TABLE source_orders (
  order_id BIGINT,
  user_id BIGINT,
  amount DECIMAL(10, 2),
  order_time AS PROCTIME()
) WITH (
  'connector' = 'datagen',
  'rows-per-second' = '3',
  'fields.order_id.kind' = 'sequence',
  'fields.order_id.start' = '10001',
  'fields.order_id.end' = '99999'
);

CREATE TEMPORARY TABLE sink_print (
  order_id BIGINT,
  buyer_id BIGINT,
  amount_with_tax DECIMAL(10, 2)
) WITH (
  'connector' = 'print'
);

INSERT INTO sink_print
SELECT
  order_id,
  user_id AS buyer_id,
  amount * 1.06 AS amount_with_tax
FROM source_orders;$sql$,
        20,
        'ACTIVE'
    ),
    (
        'Blackhole 吞吐压测',
        '基础演示',
        '用 datagen 生成高频数据写入 blackhole，适合验证运行时吞吐和提交链路。',
        'datagen,blackhole,benchmark',
        $sql$CREATE TEMPORARY TABLE source_metrics (
  metric_id BIGINT,
  host_name STRING,
  cpu_usage DOUBLE,
  event_time AS PROCTIME()
) WITH (
  'connector' = 'datagen',
  'rows-per-second' = '1000',
  'fields.metric_id.kind' = 'sequence',
  'fields.metric_id.start' = '1',
  'fields.metric_id.end' = '100000000'
);

CREATE TEMPORARY TABLE sink_blackhole (
  metric_id BIGINT,
  host_name STRING,
  cpu_usage DOUBLE
) WITH (
  'connector' = 'blackhole'
);

INSERT INTO sink_blackhole
SELECT metric_id, host_name, cpu_usage
FROM source_metrics;$sql$,
        30,
        'ACTIVE'
    ),
    (
        '实时过滤清洗',
        '流式处理',
        '过滤低金额订单并规范字段，输出到 print。',
        'streaming,filter,print',
        $sql$CREATE TEMPORARY TABLE source_orders (
  order_id BIGINT,
  user_id BIGINT,
  amount DECIMAL(10, 2),
  order_time AS PROCTIME()
) WITH (
  'connector' = 'datagen',
  'rows-per-second' = '5',
  'fields.order_id.kind' = 'sequence',
  'fields.order_id.start' = '1',
  'fields.order_id.end' = '100000'
);

CREATE TEMPORARY TABLE sink_print (
  order_id BIGINT,
  user_id BIGINT,
  amount DECIMAL(10, 2),
  order_level STRING
) WITH (
  'connector' = 'print'
);

INSERT INTO sink_print
SELECT
  order_id,
  user_id,
  amount,
  CASE WHEN amount >= 500 THEN 'HIGH' ELSE 'NORMAL' END AS order_level
FROM source_orders
WHERE amount >= 10;$sql$,
        40,
        'ACTIVE'
    ),
    (
        '滚动窗口计数',
        '流式处理',
        '基于处理时间做 10 秒滚动窗口聚合，使用内置 datagen 和 print。',
        'streaming,tumble,window',
        $sql$CREATE TEMPORARY TABLE source_clicks (
  user_id BIGINT,
  page_id STRING,
  event_time AS PROCTIME()
) WITH (
  'connector' = 'datagen',
  'rows-per-second' = '20',
  'fields.user_id.kind' = 'random',
  'fields.user_id.min' = '1',
  'fields.user_id.max' = '100'
);

CREATE TEMPORARY TABLE sink_print (
  window_start TIMESTAMP(3),
  window_end TIMESTAMP(3),
  click_count BIGINT
) WITH (
  'connector' = 'print'
);

INSERT INTO sink_print
SELECT
  window_start,
  window_end,
  COUNT(*) AS click_count
FROM TABLE(
  TUMBLE(TABLE source_clicks, DESCRIPTOR(event_time), INTERVAL '10' SECOND)
)
GROUP BY window_start, window_end;$sql$,
        50,
        'ACTIVE'
    ),
    (
        '维表 Join 演示',
        '流式处理',
        '使用内联维表和 datagen 订单流做 Join，输出用户等级标签。',
        'streaming,join,values',
        $sql$CREATE TEMPORARY TABLE source_orders (
  order_id BIGINT,
  user_id BIGINT,
  amount DECIMAL(10, 2),
  order_time AS PROCTIME()
) WITH (
  'connector' = 'datagen',
  'rows-per-second' = '5',
  'fields.user_id.kind' = 'random',
  'fields.user_id.min' = '1',
  'fields.user_id.max' = '5'
);

CREATE TEMPORARY TABLE sink_print (
  order_id BIGINT,
  user_id BIGINT,
  user_level STRING,
  amount DECIMAL(10, 2)
) WITH (
  'connector' = 'print'
);

INSERT INTO sink_print
SELECT
  orders.order_id,
  orders.user_id,
  users.user_level,
  orders.amount
FROM source_orders AS orders
JOIN (
  VALUES
    (1, 'VIP'),
    (2, 'VIP'),
    (3, 'NORMAL'),
    (4, 'NORMAL'),
    (5, 'NEW')
) AS users(user_id, user_level)
ON orders.user_id = users.user_id;$sql$,
        60,
        'ACTIVE'
    ),
    (
        '批量常量结果集',
        '批式分析',
        '用 VALUES 构造小型批数据并输出，适合验证批模式 SQL。',
        'batch,values,print',
        $sql$CREATE TEMPORARY TABLE sink_print (
  product_id INT,
  product_name STRING,
  price DECIMAL(10, 2)
) WITH (
  'connector' = 'print'
);

INSERT INTO sink_print
SELECT *
FROM (
  VALUES
    (1, 'keyboard', CAST(199.00 AS DECIMAL(10, 2))),
    (2, 'mouse', CAST(89.00 AS DECIMAL(10, 2))),
    (3, 'monitor', CAST(1299.00 AS DECIMAL(10, 2)))
) AS products(product_id, product_name, price);$sql$,
        70,
        'ACTIVE'
    ),
    (
        '批量分组汇总',
        '批式分析',
        '用 VALUES 构造订单明细并按品类汇总金额。',
        'batch,aggregate,values',
        $sql$CREATE TEMPORARY TABLE sink_print (
  category STRING,
  order_count BIGINT,
  total_amount DECIMAL(10, 2)
) WITH (
  'connector' = 'print'
);

INSERT INTO sink_print
SELECT
  category,
  COUNT(*) AS order_count,
  SUM(amount) AS total_amount
FROM (
  VALUES
    ('book', CAST(29.90 AS DECIMAL(10, 2))),
    ('book', CAST(58.00 AS DECIMAL(10, 2))),
    ('digital', CAST(399.00 AS DECIMAL(10, 2))),
    ('digital', CAST(1299.00 AS DECIMAL(10, 2))),
    ('daily', CAST(18.50 AS DECIMAL(10, 2)))
) AS orders(category, amount)
GROUP BY category;$sql$,
        80,
        'ACTIVE'
    ),
    (
        '批量 TopN',
        '批式分析',
        '用窗口函数计算销售额 TopN，适合验证 SQL 语法和批作业执行。',
        'batch,topn,window-function',
        $sql$CREATE TEMPORARY TABLE sink_print (
  rn BIGINT,
  product_name STRING,
  sales_amount DECIMAL(10, 2)
) WITH (
  'connector' = 'print'
);

INSERT INTO sink_print
SELECT rn, product_name, sales_amount
FROM (
  SELECT
    product_name,
    sales_amount,
    ROW_NUMBER() OVER (ORDER BY sales_amount DESC) AS rn
  FROM (
    VALUES
      ('keyboard', CAST(3200.00 AS DECIMAL(10, 2))),
      ('mouse', CAST(1800.00 AS DECIMAL(10, 2))),
      ('monitor', CAST(8600.00 AS DECIMAL(10, 2))),
      ('desk', CAST(4100.00 AS DECIMAL(10, 2)))
  ) AS sales(product_name, sales_amount)
) AS ranked
WHERE rn <= 3;$sql$,
        90,
        'ACTIVE'
    ),
    (
        'Paimon 建表写入',
        'Paimon 批式',
        '使用系统预置的内置 RustFS Paimon Catalog，并用 VALUES 写入一张最小订单表。',
        'paimon,batch,rustfs',
        '$' || '{rayflow-paimon-catalog}' || $sql$

CREATE DATABASE IF NOT EXISTS quickstart;

CREATE TABLE IF NOT EXISTS quickstart.orders (
  order_id BIGINT,
  user_id BIGINT,
  amount DECIMAL(10, 2),
  dt STRING,
  PRIMARY KEY (order_id) NOT ENFORCED
) WITH (
  'bucket' = '2',
  'file.format' = 'parquet'
);

INSERT INTO quickstart.orders
SELECT *
FROM (
  VALUES
    (1, 101, CAST(29.90 AS DECIMAL(10, 2)), '2026-07-11'),
    (2, 102, CAST(58.00 AS DECIMAL(10, 2)), '2026-07-11'),
    (3, 101, CAST(199.00 AS DECIMAL(10, 2)), '2026-07-12')
) AS orders(order_id, user_id, amount, dt);$sql$,
        100,
        'ACTIVE'
    ),
    (
        'Paimon 批量追加',
        'Paimon 批式',
        '向 quickstart.orders 追加一批订单数据，适合上手测试写入链路。',
        'paimon,batch,insert',
        '$' || '{rayflow-paimon-catalog}' || $sql$

CREATE DATABASE IF NOT EXISTS quickstart;

CREATE TABLE IF NOT EXISTS quickstart.orders (
  order_id BIGINT,
  user_id BIGINT,
  amount DECIMAL(10, 2),
  dt STRING,
  PRIMARY KEY (order_id) NOT ENFORCED
) WITH (
  'bucket' = '2',
  'file.format' = 'parquet'
);

INSERT INTO quickstart.orders
SELECT *
FROM (
  VALUES
    (4, 103, CAST(88.00 AS DECIMAL(10, 2)), '2026-07-12'),
    (5, 104, CAST(168.00 AS DECIMAL(10, 2)), '2026-07-12'),
    (6, 101, CAST(32.50 AS DECIMAL(10, 2)), '2026-07-13')
) AS orders(order_id, user_id, amount, dt);$sql$,
        110,
        'ACTIVE'
    ),
    (
        'Paimon 覆盖写入',
        'Paimon 批式',
        '使用 INSERT OVERWRITE 覆盖指定分区数据，适合理解 Paimon 批式重算和分区覆盖。',
        'paimon,batch,overwrite',
        '$' || '{rayflow-paimon-catalog}' || $sql$

CREATE DATABASE IF NOT EXISTS quickstart;

CREATE TABLE IF NOT EXISTS quickstart.daily_inventory (
  dt STRING,
  sku_id BIGINT,
  stock_qty INT,
  PRIMARY KEY (dt, sku_id) NOT ENFORCED
) PARTITIONED BY (dt) WITH (
  'bucket' = '2',
  'file.format' = 'parquet'
);

INSERT OVERWRITE quickstart.daily_inventory PARTITION (dt = '2026-07-12')
SELECT *
FROM (
  VALUES
    (1001, 36),
    (1002, 18),
    (1003, 72)
) AS inventory(sku_id, stock_qty);$sql$,
        120,
        'ACTIVE'
    ),
    (
        'Paimon 汇总宽表',
        'Paimon 批式',
        '从 Paimon 明细表按日期汇总到 daily_sales，适合快速理解批式入湖和汇总。',
        'paimon,batch,aggregate',
        '$' || '{rayflow-paimon-catalog}' || $sql$

CREATE DATABASE IF NOT EXISTS quickstart;

CREATE TABLE IF NOT EXISTS quickstart.orders (
  order_id BIGINT,
  user_id BIGINT,
  amount DECIMAL(10, 2),
  dt STRING,
  PRIMARY KEY (order_id) NOT ENFORCED
) WITH (
  'bucket' = '2',
  'file.format' = 'parquet'
);

CREATE TABLE IF NOT EXISTS quickstart.daily_sales (
  dt STRING,
  order_count BIGINT,
  total_amount DECIMAL(18, 2),
  PRIMARY KEY (dt) NOT ENFORCED
) WITH (
  'bucket' = '1',
  'file.format' = 'parquet'
);

INSERT INTO quickstart.daily_sales
SELECT
  dt,
  COUNT(*) AS order_count,
  SUM(amount) AS total_amount
FROM quickstart.orders
GROUP BY dt;$sql$,
        130,
        'ACTIVE'
    )
) AS seed(
    template_name,
    template_category,
    description,
    job_tags,
    content,
    sort_order,
    status
)
WHERE NOT EXISTS (
      SELECT 1
      FROM rf_flink_job_template existing
      WHERE existing.template_category = seed.template_category
        AND existing.template_name = seed.template_name
        AND existing.deleted = 0
  );
