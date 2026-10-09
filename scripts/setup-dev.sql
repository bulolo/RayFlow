-- ==============================================================================
-- RayFlow 开发测试工作空间配置脚本
-- 约束:
--   1. 仅允许初始化本地调试数据
--   2. 禁止在本文件中维护表结构, 所有 DDL 必须通过 Flyway migration 维护
-- ==============================================================================

\set ON_ERROR_STOP on

BEGIN;

-- ------------------------------------------------------------------------------
-- 系统默认工作空间校验
-- ------------------------------------------------------------------------------

DO $$
DECLARE
  v_tenant_id BIGINT;
  v_missing TEXT[];
BEGIN
  SELECT id INTO v_tenant_id
  FROM rf_tenant
  WHERE tenant_slug = 'default'
    AND deleted = 0
  LIMIT 1;

  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION '默认工作空间不存在，请先启动后端完成系统初始化';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM rf_paimon_catalog
    WHERE tenant_id = v_tenant_id
      AND catalog_name = 'rayflow-paimon'
      AND status = 'ACTIVE'
      AND deleted = 0
  ) THEN
    v_missing := array_append(v_missing, '内置 RustFS Paimon Catalog');
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM rf_variable
    WHERE tenant_id = v_tenant_id
      AND variable_name = 'rayflow-paimon-catalog'
      AND deleted = 0
  ) THEN
    v_missing := array_append(v_missing, '${rayflow-paimon-catalog}');
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM rf_user
    WHERE username = 'admin@rayflow.cn'
      AND deleted = 0
  ) THEN
    v_missing := array_append(v_missing, '默认管理员 admin@rayflow.cn');
  END IF;

  IF array_length(v_missing, 1) IS NOT NULL THEN
    RAISE EXCEPTION '系统预置资源缺失: %。请先启动或重启后端完成系统初始化', array_to_string(v_missing, ', ');
  END IF;
END $$;

SELECT id AS default_tenant_id
FROM rf_tenant
WHERE tenant_slug = 'default'
  AND deleted = 0
LIMIT 1
\gset

-- ------------------------------------------------------------------------------
-- 开发工作空间
-- ------------------------------------------------------------------------------

INSERT INTO rf_tenant (
  tenant_name,
  tenant_slug,
  status,
  description,
  default_parallelism,
  savepoint_retention,
  job_version_retention,
  job_execution_retention
)
VALUES (
  '开发',
  'dev',
  'ACTIVE',
  'make setup-dev 初始化的开发测试工作空间',
  1,
  5,
  5,
  10
)
ON CONFLICT (tenant_slug) DO UPDATE
SET
  tenant_name = EXCLUDED.tenant_name,
  status = EXCLUDED.status,
  description = EXCLUDED.description,
  default_parallelism = EXCLUDED.default_parallelism,
  savepoint_retention = EXCLUDED.savepoint_retention,
  job_version_retention = EXCLUDED.job_version_retention,
  job_execution_retention = EXCLUDED.job_execution_retention,
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0;

SELECT id AS dev_tenant_id
FROM rf_tenant
WHERE tenant_slug = 'dev'
  AND deleted = 0
LIMIT 1
\gset

INSERT INTO rf_tenant_user (
  tenant_id,
  user_id
)
SELECT
  :dev_tenant_id,
  u.id
FROM rf_user u
WHERE u.username = 'admin@rayflow.cn'
  AND u.deleted = 0
ON CONFLICT (tenant_id, user_id) DO UPDATE
SET
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0;

INSERT INTO rf_tenant_user_role (tenant_id, user_id, role_id)
SELECT :dev_tenant_id, u.id, role.id
FROM rf_user u
JOIN rf_workspace_role role
  ON role.tenant_id = :dev_tenant_id
 AND role.system_key = 'ADMIN'
 AND role.deleted = 0
WHERE u.username = 'admin@rayflow.cn'
  AND u.deleted = 0
ON CONFLICT DO NOTHING;

-- ------------------------------------------------------------------------------
-- 工作空间插件
-- StreamPark 数据库来源由 make setup-dev 加密后单独写入。
-- ------------------------------------------------------------------------------

INSERT INTO rf_plugin_installation (
  plugin_key,
  installed_version,
  tenant_id
)
VALUES (
  'streampark-migration',
  '1.0.0',
  :dev_tenant_id
)
ON CONFLICT (tenant_id, plugin_key) WHERE deleted = 0 DO UPDATE
SET
  installed_version = EXCLUDED.installed_version,
  updated_at = CURRENT_TIMESTAMP;

UPDATE rf_notification_channel
SET
  type = 'inapp',
  config_json = '{}',
  enabled = 1,
  updated_at = CURRENT_TIMESTAMP
WHERE tenant_id = :dev_tenant_id
  AND name = '站内通知'
  AND deleted = 0;

INSERT INTO rf_notification_channel (
  name,
  type,
  config_json,
  enabled,
  tenant_id
)
SELECT
  '站内通知',
  'inapp',
  '{}',
  1,
  :dev_tenant_id
WHERE NOT EXISTS (
  SELECT 1
  FROM rf_notification_channel
  WHERE tenant_id = :dev_tenant_id
    AND name = '站内通知'
    AND deleted = 0
);

INSERT INTO rf_paimon_catalog (
  catalog_name,
  warehouse,
  metastore_type,
  options,
  status,
  description,
  tenant_id
)
SELECT
  'rayflow-paimon',
  regexp_replace(source.warehouse, '/lakehouse(/[^/]+)?$', '/lakehouse/dev'),
  source.metastore_type,
  source.options,
  source.status,
  source.description,
  :dev_tenant_id
FROM rf_paimon_catalog source
WHERE source.tenant_id = :default_tenant_id
  AND source.catalog_name = 'rayflow-paimon'
  AND source.deleted = 0
ON CONFLICT (tenant_id, catalog_name) WHERE deleted = 0 DO UPDATE
SET
  warehouse = EXCLUDED.warehouse,
  metastore_type = EXCLUDED.metastore_type,
  options = EXCLUDED.options,
  status = EXCLUDED.status,
  description = EXCLUDED.description,
  updated_at = CURRENT_TIMESTAMP;

INSERT INTO rf_variable (
  variable_name,
  variable_value,
  description,
  tenant_id
)
SELECT
  'rayflow-paimon-catalog',
  regexp_replace(source.variable_value, '''warehouse'' = ''s3://([^'']+)/lakehouse(/[^'']+)?''', '''warehouse'' = ''s3://\1/lakehouse/dev'''),
  source.description,
  :dev_tenant_id
FROM rf_variable source
WHERE source.tenant_id = :default_tenant_id
  AND source.variable_name = 'rayflow-paimon-catalog'
  AND source.deleted = 0
ON CONFLICT (tenant_id, variable_name) WHERE deleted = 0 DO UPDATE
SET
  variable_value = EXCLUDED.variable_value,
  description = EXCLUDED.description,
  updated_at = CURRENT_TIMESTAMP;

-- ------------------------------------------------------------------------------
-- 测试环境 Paimon Catalog
-- ------------------------------------------------------------------------------

INSERT INTO rf_paimon_catalog (
  catalog_name,
  warehouse,
  metastore_type,
  options,
  status,
  description,
  tenant_id
)
SELECT
  source.catalog_name,
  source.warehouse,
  'filesystem',
  jsonb_build_object(
    'type', 'paimon',
    's3.endpoint', :'test_paimon_endpoint',
    's3.access-key', :'test_paimon_access_key',
    's3.secret-key', :'test_paimon_secret_key',
    's3.path.style.access', 'true',
    's3.region', 'us-east-1',
    'fs.s3a.connection.timeout', '600',
    'fs.s3a.connection.maximum', '800'
  )::text,
  'ACTIVE',
  source.description,
  :dev_tenant_id
FROM (
  VALUES
    ('paimon', 's3://lakedata/rayflow-paimon', '测试环境 Paimon Catalog')
) AS source(catalog_name, warehouse, description)
ON CONFLICT (tenant_id, catalog_name) WHERE deleted = 0 DO UPDATE
SET
  warehouse = EXCLUDED.warehouse,
  metastore_type = EXCLUDED.metastore_type,
  options = EXCLUDED.options,
  status = EXCLUDED.status,
  description = EXCLUDED.description,
  updated_at = CURRENT_TIMESTAMP;

INSERT INTO rf_variable (
  variable_name,
  variable_value,
  description,
  tenant_id
)
SELECT
  source.variable_name,
  format($catalog_sql$
CREATE CATALOG paimon WITH (
  'type' = 'paimon',
  'warehouse' = %L,
  's3.endpoint' = %L,
  's3.access-key' = %L,
  's3.secret-key' = %L,
  's3.path.style.access' = 'true',
  's3.region' = 'us-east-1',
  'fs.s3a.connection.timeout' = '600',
  'fs.s3a.connection.maximum' = '800'
);

USE CATALOG paimon;
$catalog_sql$,
    source.warehouse,
    :'test_paimon_endpoint',
    :'test_paimon_access_key',
    :'test_paimon_secret_key'
  ),
  source.description,
  :dev_tenant_id
FROM (
  VALUES
    ('paimon-catalog', 's3://lakedata/rayflow-paimon', '测试环境 Paimon Catalog 变量')
) AS source(variable_name, warehouse, description)
ON CONFLICT (tenant_id, variable_name) WHERE deleted = 0 DO UPDATE
SET
  variable_value = EXCLUDED.variable_value,
  description = EXCLUDED.description,
  updated_at = CURRENT_TIMESTAMP;

-- ------------------------------------------------------------------------------
-- 测试环境 StarRocks、Debezium 和 Kafka
-- ------------------------------------------------------------------------------

INSERT INTO rf_starrocks_connection (
  connection_name,
  fe_address,
  query_port,
  username,
  password,
  default_database,
  status,
  connection_status,
  description,
  tenant_id
)
VALUES (
  'starrocks',
  :'test_starrocks_host',
  :'test_starrocks_port',
  :'test_starrocks_username',
  :'test_starrocks_password',
  :'test_starrocks_database',
  'ACTIVE',
  'UNTESTED',
  '测试环境 StarRocks 连接',
  :dev_tenant_id
)
ON CONFLICT (tenant_id, connection_name) WHERE deleted = 0 DO UPDATE
SET
  fe_address = EXCLUDED.fe_address,
  query_port = EXCLUDED.query_port,
  username = EXCLUDED.username,
  password = EXCLUDED.password,
  default_database = EXCLUDED.default_database,
  status = EXCLUDED.status,
  description = EXCLUDED.description,
  updated_at = CURRENT_TIMESTAMP;

-- StarRocks 4.1 测试连接，与原 starrocks 连接独立维护。
INSERT INTO rf_starrocks_connection (
  connection_name, fe_address, query_port, username, password,
  default_database, status, connection_status, description, tenant_id
)
VALUES (
  'starrocks4.1', '192.168.103.170', 19030,
  'root', '@dakewe2022',
  '', 'ACTIVE', 'UNTESTED', '测试环境 StarRocks 4.1 连接', :dev_tenant_id
)
ON CONFLICT (tenant_id, connection_name) WHERE deleted = 0 DO UPDATE
SET
  fe_address = EXCLUDED.fe_address,
  query_port = EXCLUDED.query_port,
  username = EXCLUDED.username,
  password = EXCLUDED.password,
  status = EXCLUDED.status,
  description = EXCLUDED.description,
  updated_at = CURRENT_TIMESTAMP;

INSERT INTO rf_debezium_connector (
  connector_name,
  connect_url,
  status,
  description,
  tenant_id
)
VALUES (
  'debezium connect',
  :'test_debezium_connect_url',
  'UNTESTED',
  '测试环境 Debezium / Kafka Connect 服务',
  :dev_tenant_id
)
ON CONFLICT (tenant_id, connector_name) WHERE deleted = 0 DO UPDATE
SET
  connect_url = EXCLUDED.connect_url,
  status = EXCLUDED.status,
  description = EXCLUDED.description,
  updated_at = CURRENT_TIMESTAMP;

INSERT INTO rf_kafka_cluster (
  cluster_name,
  bootstrap_servers,
  security_protocol,
  connection_status,
  status,
  description,
  tenant_id
)
VALUES (
  'kafka',
  :'test_kafka_bootstrap_servers',
  'PLAINTEXT',
  'UNTESTED',
  'ACTIVE',
  '测试环境 Kafka 集群',
  :dev_tenant_id
)
ON CONFLICT (tenant_id, cluster_name) WHERE deleted = 0 DO UPDATE
SET
  bootstrap_servers = EXCLUDED.bootstrap_servers,
  security_protocol = EXCLUDED.security_protocol,
  sasl_mechanism = NULL,
  username = NULL,
  password = NULL,
  connection_status = EXCLUDED.connection_status,
  status = EXCLUDED.status,
  description = EXCLUDED.description,
  updated_at = CURRENT_TIMESTAMP;

-- ------------------------------------------------------------------------------
-- 镜像仓库
-- ------------------------------------------------------------------------------

UPDATE rf_image_registry_config
SET
  registry_url = :'registry_url',
  namespace_name = :'registry_namespace',
  username = :'registry_username',
  password = :'registry_password',
  enabled = 1,
  updated_at = CURRENT_TIMESTAMP
WHERE tenant_id = :dev_tenant_id
  AND deleted = 0;

INSERT INTO rf_image_registry_config (
  registry_url,
  namespace_name,
  username,
  password,
  enabled,
  tenant_id
)
SELECT
  :'registry_url',
  :'registry_namespace',
  :'registry_username',
  :'registry_password',
  1,
  :dev_tenant_id
WHERE NOT EXISTS (
  SELECT 1
  FROM rf_image_registry_config
  WHERE tenant_id = :dev_tenant_id
    AND deleted = 0
);

-- ------------------------------------------------------------------------------
-- 本地开发/调试 Flink 运行时
-- 说明:
--   系统启动会预置 PLATFORM 范围的平台运行时。
--   以下 TENANT 范围运行时仅用于本地调试和开发数据初始化。
--   standalone 标记 RUNTIME_MANAGED，表示本地 Standalone 运行时自行处理作业依赖。
-- ------------------------------------------------------------------------------

UPDATE rf_flink_cluster
SET
  cluster_type = 'standalone',
  deployment_mode = 'session',
  address = :'runtime_url',
  gateway_address = :'runtime_gateway_url',
  status = 'UNTESTED',
  flink_version = :'flink_version',
  jar_baseline = 'RUNTIME_MANAGED',
  description = '开发 Flink Runtime',
  gateway_status = 'UNREACHABLE',
  cluster_scope = 'TENANT',
  tenant_id = :dev_tenant_id,
  updated_at = CURRENT_TIMESTAMP
WHERE cluster_name = 'standalone'
  AND tenant_id = :dev_tenant_id
  AND deleted = 0;

INSERT INTO rf_flink_cluster (
  cluster_name,
  cluster_type,
  deployment_mode,
  address,
  gateway_address,
  status,
  flink_version,
  jar_baseline,
  description,
  gateway_status,
  cluster_scope,
  tenant_id
)
SELECT
  'standalone',
  'standalone',
  'session',
  :'runtime_url',
  :'runtime_gateway_url',
  'UNTESTED',
  :'flink_version',
  'RUNTIME_MANAGED',
  '开发 Flink Runtime',
  'UNREACHABLE',
  'TENANT',
  :dev_tenant_id
WHERE NOT EXISTS (
    SELECT 1
    FROM rf_flink_cluster c
    WHERE c.cluster_name = 'standalone'
      AND c.tenant_id = :dev_tenant_id
      AND c.deleted = 0
  );

UPDATE rf_flink_cluster
SET
  cluster_type = 'kubernetes',
  deployment_mode = 'application',
  address = NULL,
  gateway_address = NULL,
  status = 'UNTESTED',
  flink_version = :'flink_version',
  namespace_name = 'flink-dev',
  service_account = 'flink',
  image = :'k8s_image',
  image_pull_policy = 'IfNotPresent',
  service_exposure_type = 'NODE_PORT',
  pod_template = $pod_template$
apiVersion: v1
kind: Pod
metadata:
  name: pod-template
spec:
  nodeSelector:
    env: "dev"
    flink: "true"
    dwd: "true"
    dws: "true"
    ads: "true"
  tolerations:
    - key: "env"
      operator: "Equal"
      value: "dev"
      effect: "NoSchedule"
  containers:
    - name: flink-main-container
      volumeMounts:
        - mountPath: /mnt/points
          name: flink-points-pvc
  volumes:
    - name: flink-points-pvc
      persistentVolumeClaim:
        claimName: flink-points-pvc
  imagePullSecrets:
    - name: image-registry-secret
$pod_template$,
  default_parallelism = 1,
  default_job_manager_memory = '1024Mi',
  default_job_manager_cpu = 1,
  default_task_manager_memory = '1024Mi',
  default_task_manager_cpu = 1,
  default_task_slots = 1,
  checkpoint_dir = 'file:///mnt/points/checkpoints',
  savepoint_dir = 'file:///mnt/points/savepoints',
  jar_baseline = 'UNKNOWN',
  description = '开发 Kubernetes Application Flink Runtime，Checkpoint/Savepoint 使用 /mnt/points 上的 flink-points-pvc',
  gateway_status = 'NOT_CONFIGURED',
  cluster_scope = 'TENANT',
  tenant_id = :dev_tenant_id,
  updated_at = CURRENT_TIMESTAMP
WHERE cluster_name = 'k8s'
  AND tenant_id = :dev_tenant_id
  AND deleted = 0;

INSERT INTO rf_flink_cluster (
  cluster_name,
  cluster_type,
  deployment_mode,
  address,
  gateway_address,
  status,
  flink_version,
  namespace_name,
  service_account,
  image,
  image_pull_policy,
  service_exposure_type,
  kube_config_ref,
  pod_template,
  default_parallelism,
  default_job_manager_memory,
  default_job_manager_cpu,
  default_task_manager_memory,
  default_task_manager_cpu,
  default_task_slots,
  checkpoint_dir,
  savepoint_dir,
  description,
  gateway_status,
  cluster_scope,
  tenant_id
)
SELECT
  'k8s',
  'kubernetes',
  'application',
  NULL,
  NULL,
  'UNTESTED',
  :'flink_version',
  'flink-dev',
  'flink',
  :'k8s_image',
  'IfNotPresent',
  'NODE_PORT',
  NULL,
  $pod_template$
apiVersion: v1
kind: Pod
metadata:
  name: pod-template
spec:
  nodeSelector:
    env: "dev"
    flink: "true"
    dwd: "true"
    dws: "true"
    ads: "true"
  tolerations:
    - key: "env"
      operator: "Equal"
      value: "dev"
      effect: "NoSchedule"
  containers:
    - name: flink-main-container
      volumeMounts:
        - mountPath: /mnt/points
          name: flink-points-pvc
  volumes:
    - name: flink-points-pvc
      persistentVolumeClaim:
        claimName: flink-points-pvc
  imagePullSecrets:
    - name: image-registry-secret
$pod_template$,
  1,
  '1024Mi',
  1,
  '1024Mi',
  1,
  1,
  'file:///mnt/points/checkpoints',
  'file:///mnt/points/savepoints',
  '开发 Kubernetes Application Flink Runtime，Checkpoint/Savepoint 使用 /mnt/points 上的 flink-points-pvc',
  'NOT_CONFIGURED',
  'TENANT',
  :dev_tenant_id
WHERE NOT EXISTS (
    SELECT 1
    FROM rf_flink_cluster c
    WHERE c.cluster_name = 'k8s'
      AND c.tenant_id = :dev_tenant_id
      AND c.deleted = 0
  );

-- CDC 节点池运行在开发 Flink 节点池，避免继承普通 k8s runtime 的 dwd 节点约束。
UPDATE rf_flink_cluster AS target
SET
  cluster_type = source.cluster_type,
  deployment_mode = source.deployment_mode,
  address = source.address,
  gateway_address = source.gateway_address,
  gateway_status = source.gateway_status,
  status = source.status,
  flink_version = source.flink_version,
  namespace_name = source.namespace_name,
  service_account = source.service_account,
  image = source.image,
  image_pull_policy = source.image_pull_policy,
  service_exposure_type = source.service_exposure_type,
  kube_config_ref = source.kube_config_ref,
  pod_template = $pod_template$
apiVersion: v1
kind: Pod
metadata:
  name: pod-template
spec:
  nodeSelector:
    env: "dev"
    flink: "true"
    ods: "true"
  tolerations:
    - key: "env"
      operator: "Equal"
      value: "dev"
      effect: "NoSchedule"
  containers:
    - name: flink-main-container
      volumeMounts:
        - mountPath: /mnt/points
          name: flink-points-pvc
  volumes:
    - name: flink-points-pvc
      persistentVolumeClaim:
        claimName: flink-points-pvc
  imagePullSecrets:
    - name: image-registry-secret
$pod_template$,
  default_parallelism = source.default_parallelism,
  default_job_manager_memory = source.default_job_manager_memory,
  default_job_manager_cpu = source.default_job_manager_cpu,
  default_task_manager_memory = source.default_task_manager_memory,
  default_task_manager_cpu = source.default_task_manager_cpu,
  default_task_slots = source.default_task_slots,
  checkpoint_dir = source.checkpoint_dir,
  savepoint_dir = source.savepoint_dir,
  jar_baseline = source.jar_baseline,
  description = source.description,
  cluster_scope = source.cluster_scope,
  tenant_id = source.tenant_id,
  updated_at = CURRENT_TIMESTAMP
FROM rf_flink_cluster AS source
WHERE target.cluster_name = 'k8s-cdc'
  AND target.tenant_id = :dev_tenant_id
  AND target.deleted = 0
  AND source.cluster_name = 'k8s'
  AND source.tenant_id = :dev_tenant_id
  AND source.deleted = 0;

INSERT INTO rf_flink_cluster (
  cluster_name,
  cluster_type,
  deployment_mode,
  address,
  gateway_address,
  gateway_status,
  status,
  flink_version,
  namespace_name,
  service_account,
  image,
  image_pull_policy,
  service_exposure_type,
  kube_config_ref,
  pod_template,
  default_parallelism,
  default_job_manager_memory,
  default_job_manager_cpu,
  default_task_manager_memory,
  default_task_manager_cpu,
  default_task_slots,
  checkpoint_dir,
  savepoint_dir,
  jar_baseline,
  description,
  cluster_scope,
  tenant_id
)
SELECT
  'k8s-cdc',
  source.cluster_type,
  source.deployment_mode,
  source.address,
  source.gateway_address,
  source.gateway_status,
  source.status,
  source.flink_version,
  source.namespace_name,
  source.service_account,
  source.image,
  source.image_pull_policy,
  source.service_exposure_type,
  source.kube_config_ref,
  $pod_template$
apiVersion: v1
kind: Pod
metadata:
  name: pod-template
spec:
  nodeSelector:
    env: "dev"
    flink: "true"
    ods: "true"
  tolerations:
    - key: "env"
      operator: "Equal"
      value: "dev"
      effect: "NoSchedule"
  containers:
    - name: flink-main-container
      volumeMounts:
        - mountPath: /mnt/points
          name: flink-points-pvc
  volumes:
    - name: flink-points-pvc
      persistentVolumeClaim:
        claimName: flink-points-pvc
  imagePullSecrets:
    - name: image-registry-secret
$pod_template$,
  source.default_parallelism,
  source.default_job_manager_memory,
  source.default_job_manager_cpu,
  source.default_task_manager_memory,
  source.default_task_manager_cpu,
  source.default_task_slots,
  source.checkpoint_dir,
  source.savepoint_dir,
  source.jar_baseline,
  source.description,
  source.cluster_scope,
  source.tenant_id
FROM rf_flink_cluster AS source
WHERE source.cluster_name = 'k8s'
  AND source.tenant_id = :dev_tenant_id
  AND source.deleted = 0
  AND NOT EXISTS (
    SELECT 1
    FROM rf_flink_cluster existing
    WHERE existing.cluster_name = 'k8s-cdc'
      AND existing.tenant_id = :dev_tenant_id
      AND existing.deleted = 0
  );

COMMIT;
