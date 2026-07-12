-- ==============================================================================
-- RayFlow 本地测试数据初始化脚本
-- 约束:
--   1. 仅允许初始化本地测试数据
--   2. 禁止在本文件中维护表结构, 所有 DDL 必须通过 Flyway migration 维护
-- ==============================================================================

\set ON_ERROR_STOP on

-- ------------------------------------------------------------------------------
-- 默认工作空间
-- ------------------------------------------------------------------------------

SELECT id AS default_tenant_id
FROM rf_tenant
WHERE tenant_slug = 'default'
LIMIT 1
\gset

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
    FROM rf_notification_channel
    WHERE tenant_id = v_tenant_id
      AND name = '站内通知'
      AND type = 'inapp'
      AND enabled = 1
      AND deleted = 0
  ) THEN
    v_missing := array_append(v_missing, '站内通知');
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM rf_paimon_catalog
    WHERE tenant_id = v_tenant_id
      AND catalog_name = 'paimon'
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

  IF array_length(v_missing, 1) IS NOT NULL THEN
    RAISE EXCEPTION '系统预置资源缺失: %。请先启动或重启后端完成系统初始化', array_to_string(v_missing, ', ');
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 模型提供商
-- ------------------------------------------------------------------------------

UPDATE rf_model_provider_config
SET
  provider = 'openai_compatible',
  base_url = 'https://ai-gateway.dakewe.cn/v1',
  api_key = 'sk-jsB3VEmrnneMsb3OVhf9m6UMuC54xzT33ysQy6lSlZvMlUDL',
  default_model = 'Dakewe-Chat',
  models = 'Dakewe-Chat',
  enabled = 1,
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE tenant_id = :default_tenant_id;

INSERT INTO rf_model_provider_config (
  provider,
  base_url,
  api_key,
  default_model,
  models,
  enabled,
  tenant_id
)
SELECT
  'openai_compatible',
  'https://ai-gateway.dakewe.cn/v1',
  'sk-jsB3VEmrnneMsb3OVhf9m6UMuC54xzT33ysQy6lSlZvMlUDL',
  'Dakewe-Chat',
  'Dakewe-Chat',
  1,
  :default_tenant_id
WHERE NOT EXISTS (
  SELECT 1
  FROM rf_model_provider_config
  WHERE tenant_id = :default_tenant_id
);

-- ------------------------------------------------------------------------------
-- 镜像仓库
-- ------------------------------------------------------------------------------

UPDATE rf_image_registry_config
SET
  registry_url = 'http://192.168.103.162:8088',
  namespace_name = 'rayflow',
  username = 'share',
  password = 'Share2026',
  enabled = 1,
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE tenant_id = :default_tenant_id;

INSERT INTO rf_image_registry_config (
  registry_url,
  namespace_name,
  username,
  password,
  enabled,
  tenant_id
)
SELECT
  'http://192.168.103.162:8088',
  'rayflow',
  'share',
  'Share2026',
  1,
  :default_tenant_id
WHERE NOT EXISTS (
  SELECT 1
  FROM rf_image_registry_config
  WHERE tenant_id = :default_tenant_id
);

-- ------------------------------------------------------------------------------
-- 变量
-- ------------------------------------------------------------------------------

UPDATE rf_variable
SET
  variable_value = '1',
  description = '数据开发默认示例变量：控制 datagen 每秒生成行数',
  tenant_id = :default_tenant_id,
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE variable_name = 'demo_rows_per_second'
  AND tenant_id = :default_tenant_id;

INSERT INTO rf_variable (
  variable_name,
  variable_value,
  description,
  tenant_id
)
SELECT
  'demo_rows_per_second',
  '1',
  '数据开发默认示例变量：控制 datagen 每秒生成行数',
  :default_tenant_id
WHERE NOT EXISTS (
    SELECT 1
    FROM rf_variable v
    WHERE v.variable_name = 'demo_rows_per_second'
      AND v.tenant_id = :default_tenant_id
  );

-- ------------------------------------------------------------------------------
-- StarRocks 连接
-- ------------------------------------------------------------------------------
UPDATE rf_starrocks_connection
SET
  fe_address = '192.168.103.201',
  query_port = 9030,
  username = 'root',
  password = '@dakewe2022',
  default_database = 'scm',
  status = 'UNTESTED',
  description = '测试 StarRocks 连接',
  tenant_id = :default_tenant_id,
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE connection_name = 'starrocks'
  AND tenant_id = :default_tenant_id;

INSERT INTO rf_starrocks_connection (
  connection_name,
  fe_address,
  query_port,
  username,
  password,
  default_database,
  status,
  description,
  tenant_id
)
SELECT
  'starrocks',
  '192.168.103.201',
  9030,
  'root',
  '@dakewe2022',
  'scm',
  'UNTESTED',
  '测试 StarRocks 连接',
  :default_tenant_id
WHERE NOT EXISTS (
  SELECT 1
  FROM rf_starrocks_connection c
  WHERE c.connection_name = 'starrocks'
    AND c.tenant_id = :default_tenant_id
);

-- ------------------------------------------------------------------------------
-- Fluss 集群 / Topic
-- ------------------------------------------------------------------------------
UPDATE rf_fluss_cluster
SET
  bootstrap_servers = 'fluss:9123',
  default_database = 'default',
  status = 'INACTIVE',
  description = 'Fluss 集群示例资源，待接入真实 Fluss 集群后启用',
  tenant_id = :default_tenant_id,
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE cluster_name = 'fluss'
  AND tenant_id = :default_tenant_id;

INSERT INTO rf_fluss_cluster (
  cluster_name,
  bootstrap_servers,
  default_database,
  status,
  description,
  tenant_id
)
SELECT
  'fluss',
  'fluss:9123',
  'default',
  'INACTIVE',
  'Fluss 集群示例资源，待接入真实 Fluss 集群后启用',
  :default_tenant_id
WHERE NOT EXISTS (
  SELECT 1
  FROM rf_fluss_cluster c
  WHERE c.cluster_name = 'fluss'
    AND c.tenant_id = :default_tenant_id
);

SELECT id AS fluss_cluster_id
FROM rf_fluss_cluster
WHERE cluster_name = 'fluss'
  AND tenant_id = :default_tenant_id
LIMIT 1
\gset

UPDATE rf_fluss_topic
SET
  cluster_id = :fluss_cluster_id,
  namespace_name = 'default',
  bucket_count = 12,
  replication_factor = 1,
  status = 'CREATED',
  description = 'Fluss Topic 示例资源',
  tenant_id = :default_tenant_id,
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE topic_name = 'demo_user_events'
  AND tenant_id = :default_tenant_id;

INSERT INTO rf_fluss_topic (
  cluster_id,
  topic_name,
  namespace_name,
  bucket_count,
  replication_factor,
  status,
  description,
  tenant_id
)
SELECT
  :fluss_cluster_id,
  'demo_user_events',
  'default',
  12,
  1,
  'CREATED',
  'Fluss Topic 示例资源',
  :default_tenant_id
WHERE NOT EXISTS (
  SELECT 1
  FROM rf_fluss_topic t
  WHERE t.topic_name = 'demo_user_events'
    AND t.tenant_id = :default_tenant_id
);

SELECT id AS platform_cluster_id
FROM rf_flink_cluster
WHERE cluster_name = '内置运行时'
  AND cluster_scope = 'PLATFORM'
LIMIT 1
\gset

-- ------------------------------------------------------------------------------
-- 本地测试/调试 Flink 运行时
-- 说明:
--   系统启动只预置 PLATFORM 范围的“内置运行时”。
--   以下 TENANT 范围运行时仅用于本地调试和测试数据初始化。
-- ------------------------------------------------------------------------------

UPDATE rf_flink_cluster
SET
  cluster_type = 'standalone',
  address = 'http://192.168.103.232:8081',
  gateway_address = NULL,
  status = 'UNTESTED',
  flink_version = '2.2.1',
  description = '测试 Flink Runtime',
  gateway_status = 'NOT_CONFIGURED',
  cluster_scope = 'TENANT',
  tenant_id = :default_tenant_id,
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE cluster_name = 'standalone-dev'
  AND tenant_id = :default_tenant_id;

INSERT INTO rf_flink_cluster (
  cluster_name,
  cluster_type,
  address,
  gateway_address,
  status,
  flink_version,
  description,
  gateway_status,
  cluster_scope,
  tenant_id
)
SELECT
  'standalone-dev',
  'standalone',
  'http://192.168.103.232:8081',
  NULL,
  'UNTESTED',
  '2.2.1',
  '测试 Flink Runtime',
  'NOT_CONFIGURED',
  'TENANT',
  :default_tenant_id
WHERE NOT EXISTS (
    SELECT 1
    FROM rf_flink_cluster c
    WHERE c.cluster_name = 'standalone-dev'
      AND c.tenant_id = :default_tenant_id
  );

SELECT id AS flink_dev_cluster_id
FROM rf_flink_cluster
WHERE cluster_name = 'standalone-dev'
  AND tenant_id = :default_tenant_id
LIMIT 1
\gset

UPDATE rf_flink_cluster
SET
  cluster_type = 'standalone',
  deployment_mode = 'session',
  address = 'http://192.168.103.151:8081',
  gateway_address = 'http://192.168.103.151:8083',
  status = 'RUNNING',
  gateway_status = 'RUNNING',
  flink_version = '2.2.1',
  description = '测试 Flink Runtime project1-flink2.2.1',
  cluster_scope = 'TENANT',
  tenant_id = :default_tenant_id,
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE cluster_name = 'project1-flink2.2.1'
  AND tenant_id = :default_tenant_id;

INSERT INTO rf_flink_cluster (
  cluster_name,
  cluster_type,
  deployment_mode,
  address,
  gateway_address,
  status,
  gateway_status,
  flink_version,
  description,
  cluster_scope,
  tenant_id
)
SELECT
  'project1-flink2.2.1',
  'standalone',
  'session',
  'http://192.168.103.151:8081',
  'http://192.168.103.151:8083',
  'RUNNING',
  'RUNNING',
  '2.2.1',
  '测试 Flink Runtime project1-flink2.2.1',
  'TENANT',
  :default_tenant_id
WHERE NOT EXISTS (
    SELECT 1
    FROM rf_flink_cluster c
    WHERE c.cluster_name = 'project1-flink2.2.1'
      AND c.tenant_id = :default_tenant_id
  );


UPDATE rf_flink_cluster
SET
  cluster_type = 'kubernetes',
  deployment_mode = 'application',
  address = NULL,
  gateway_address = NULL,
  status = 'UNTESTED',
  flink_version = '2.2.1',
  namespace_name = 'flink-dev',
  service_account = 'flink-dev',
  image = '192.168.103.162:8088/rayflow/flink:2.2.1',
  image_pull_policy = 'IfNotPresent',
  service_exposure_type = 'NODE_PORT',
  kube_config_ref = NULL,
  pod_template = $pod_template$
apiVersion: v1
kind: Pod
metadata:
  name: pod-template
spec:
  nodeSelector:
    env: dev
    flink: "true"
    dwd: "true"
  tolerations:
    - key: "env"
      operator: "Equal"
      value: dev-flink
      effect: "NoSchedule"
  containers:
    - name: flink-main-container
      imagePullPolicy: IfNotPresent
      volumeMounts:
        - mountPath: /tmp/points
          name: flink-points-pvc
  volumes:
    - name: flink-points-pvc
      persistentVolumeClaim:
        claimName: flink-points-pvc
  imagePullSecrets:
    - name: image-registry-secret
$pod_template$,
  default_parallelism = 1,
  default_job_manager_memory = '1024m',
  default_job_manager_cpu = 1,
  default_task_manager_memory = '1024m',
  default_task_manager_cpu = 1,
  default_task_slots = 1,
  checkpoint_dir = 's3://rayflow-artifacts/checkpoints/k8s-app-dev',
  savepoint_dir = 's3://rayflow-artifacts/savepoints/k8s-app-dev',
  description = '测试 Kubernetes Application Flink Runtime，Kube Config 留空时使用容器 /root/.kube/config',
  gateway_status = 'NOT_CONFIGURED',
  cluster_scope = 'TENANT',
  tenant_id = :default_tenant_id,
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE cluster_name = 'k8s-app-dev'
  AND tenant_id = :default_tenant_id;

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
  'k8s-app-dev',
  'kubernetes',
  'application',
  NULL,
  NULL,
  'UNTESTED',
  '2.2.1',
  'flink-dev',
  'flink-dev',
  '192.168.103.162:8088/rayflow/flink:2.2.1',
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
    env: dev
    flink: "true"
    dwd: "true"
  tolerations:
    - key: "env"
      operator: "Equal"
      value: dev-flink
      effect: "NoSchedule"
  containers:
    - name: flink-main-container
      imagePullPolicy: IfNotPresent
      volumeMounts:
        - mountPath: /tmp/points
          name: flink-points-pvc
  volumes:
    - name: flink-points-pvc
      persistentVolumeClaim:
        claimName: flink-points-pvc
  imagePullSecrets:
    - name: image-registry-secret
$pod_template$,
  1,
  '1024m',
  1,
  '1024m',
  1,
  1,
  's3://rayflow-artifacts/checkpoints/k8s-app-dev',
  's3://rayflow-artifacts/savepoints/k8s-app-dev',
  '测试 Kubernetes Application Flink Runtime，Kube Config 留空时使用容器 /root/.kube/config',
  'NOT_CONFIGURED',
  'TENANT',
  :default_tenant_id
WHERE NOT EXISTS (
    SELECT 1
    FROM rf_flink_cluster c
    WHERE c.cluster_name = 'k8s-app-dev'
      AND c.tenant_id = :default_tenant_id
  );

SELECT id AS flink_k8s_application_cluster_id
FROM rf_flink_cluster
WHERE cluster_name = 'k8s-app-dev'
  AND tenant_id = :default_tenant_id
LIMIT 1
\gset

-- ------------------------------------------------------------------------------
-- 学习示例
-- ------------------------------------------------------------------------------

-- 系统启动会预置 Paimon ODS/DWD/DWS 学习示例和学习调度工作流。
-- 本地测试脚本不再维护示例作业，避免系统学习数据和本地调试数据混在一起。
