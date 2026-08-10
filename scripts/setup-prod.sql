-- ==============================================================================
-- RayFlow 生产基础数据配置脚本
-- 约束:
--   1. 幂等初始化生产工作空间、基础资源和 Flink 运行时
--   2. 禁止维护表结构，所有 DDL 必须通过 Flyway migration 管理
-- ==============================================================================

\set ON_ERROR_STOP on

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM rf_tenant
    WHERE tenant_slug = 'default'
      AND deleted = 0
  ) THEN
    RAISE EXCEPTION '默认组织不存在，请先启动生产后端完成系统初始化';
  END IF;
END $$;

SELECT id AS default_tenant_id
FROM rf_tenant
WHERE tenant_slug = 'default'
  AND deleted = 0
LIMIT 1
\gset

-- ------------------------------------------------------------------------------
-- 生产工作空间
-- ------------------------------------------------------------------------------

UPDATE rf_tenant
SET tenant_name = '生产',
    status = 'ACTIVE',
    description = 'make setup-prod 初始化的生产工作空间',
    default_parallelism = 1,
    savepoint_retention = 10,
    job_version_retention = 10,
    job_execution_retention = 30,
    updated_at = CURRENT_TIMESTAMP,
    deleted = 0
WHERE tenant_slug = 'prod';

INSERT INTO rf_tenant (
  tenant_name, tenant_slug, status, description, default_parallelism,
  savepoint_retention, job_version_retention, job_execution_retention
)
SELECT '生产', 'prod', 'ACTIVE', 'make setup-prod 初始化的生产工作空间',
       1, 10, 10, 30
WHERE NOT EXISTS (SELECT 1 FROM rf_tenant WHERE tenant_slug = 'prod');

SELECT id AS prod_tenant_id
FROM rf_tenant
WHERE tenant_slug = 'prod' AND deleted = 0
LIMIT 1
\gset

INSERT INTO rf_user (
  username,
  password,
  nickname,
  email,
  role,
  status
)
VALUES
  (
    'chen_yigao',
    '$2a$10$B7aSacPghpA2mvdmaeQIWePqW72bNM7Xb/J3SaQoEiYTzKN5dSWl2',
    '陈逸皋',
    'chen_yigao@dakewe.com',
    'USER',
    1
  ),
  (
    'huang_jiabin',
    '$2a$10$B7aSacPghpA2mvdmaeQIWePqW72bNM7Xb/J3SaQoEiYTzKN5dSWl2',
    '黄佳彬',
    'huang_jiabin@dakewe.com',
    'USER',
    1
  ),
  (
    'huang_chuanyun',
    '$2a$10$B7aSacPghpA2mvdmaeQIWePqW72bNM7Xb/J3SaQoEiYTzKN5dSWl2',
    '黄传运',
    'huang_chuanyun@dakewe.com',
    'USER',
    1
  ),
  (
    'zheng_jiasheng',
    '$2a$10$B7aSacPghpA2mvdmaeQIWePqW72bNM7Xb/J3SaQoEiYTzKN5dSWl2',
    '郑佳生',
    'zheng_jiasheng@dakewe.com',
    'USER',
    1
  ),
  (
    'chen_peixin',
    '$2a$10$B7aSacPghpA2mvdmaeQIWePqW72bNM7Xb/J3SaQoEiYTzKN5dSWl2',
    '陈沛鑫',
    'chen_peixin@dakewe.com',
    'USER',
    1
  )
ON CONFLICT (username) DO UPDATE
SET
  nickname = EXCLUDED.nickname,
  email = EXCLUDED.email,
  role = EXCLUDED.role,
  status = EXCLUDED.status,
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0;

INSERT INTO rf_tenant_user (tenant_id, user_id, tenant_role)
SELECT :prod_tenant_id, u.id, 'ADMIN'
FROM rf_user u
WHERE u.username IN (
    'admin@rayflow.cn',
    'chen_yigao',
    'huang_jiabin',
    'huang_chuanyun',
    'zheng_jiasheng',
    'chen_peixin'
  )
  AND u.deleted = 0
ON CONFLICT (tenant_id, user_id) DO UPDATE
SET tenant_role = 'ADMIN', updated_at = CURRENT_TIMESTAMP, deleted = 0;

UPDATE rf_notification_channel
SET type = 'inapp', config_json = '{}', enabled = 1,
    updated_at = CURRENT_TIMESTAMP, deleted = 0
WHERE tenant_id = :prod_tenant_id AND name = '站内通知';

INSERT INTO rf_notification_channel (name, type, config_json, enabled, tenant_id)
SELECT '站内通知', 'inapp', '{}', 1, :prod_tenant_id
WHERE NOT EXISTS (
  SELECT 1 FROM rf_notification_channel
  WHERE tenant_id = :prod_tenant_id AND name = '站内通知'
);

UPDATE rf_notification_channel
SET type = 'wecom',
    config_json = '{"webhook_url":"https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=9b093a19-b404-4df5-b5e5-b728aa409903"}',
    enabled = 1,
    updated_at = CURRENT_TIMESTAMP,
    deleted = 0
WHERE tenant_id = :prod_tenant_id AND name = '企业微信生产';

INSERT INTO rf_notification_channel (name, type, config_json, enabled, tenant_id)
SELECT '企业微信生产', 'wecom', '{"webhook_url":"https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=9b093a19-b404-4df5-b5e5-b728aa409903"}', 1, :prod_tenant_id
WHERE NOT EXISTS (
  SELECT 1 FROM rf_notification_channel
  WHERE tenant_id = :prod_tenant_id AND name = '企业微信生产'
);

-- 从 default 工作空间复制系统预置的 Paimon 基础资源，使用独立生产目录。
INSERT INTO rf_paimon_catalog (
  catalog_name, warehouse, metastore_type, options, status, description, tenant_id
)
SELECT 'rayflow-paimon',
       regexp_replace(source.warehouse, '/lakehouse(/[^/]+)?$', '/lakehouse/prod'),
       source.metastore_type, source.options, source.status, source.description,
       :prod_tenant_id
FROM rf_paimon_catalog source
WHERE source.tenant_id = :default_tenant_id
  AND source.catalog_name = 'rayflow-paimon' AND source.deleted = 0
ON CONFLICT (tenant_id, catalog_name) WHERE deleted = 0 DO UPDATE
SET warehouse = EXCLUDED.warehouse,
    metastore_type = EXCLUDED.metastore_type,
    options = EXCLUDED.options,
    status = EXCLUDED.status,
    description = EXCLUDED.description,
    updated_at = CURRENT_TIMESTAMP;

INSERT INTO rf_variable (variable_name, variable_value, description, tenant_id)
SELECT 'rayflow-paimon-catalog',
       regexp_replace(source.variable_value,
         '''warehouse'' = ''s3://([^'']+)/lakehouse(/[^'']+)?''',
         '''warehouse'' = ''s3://\1/lakehouse/prod'''),
       source.description, :prod_tenant_id
FROM rf_variable source
WHERE source.tenant_id = :default_tenant_id
  AND source.variable_name = 'rayflow-paimon-catalog' AND source.deleted = 0
ON CONFLICT (tenant_id, variable_name) WHERE deleted = 0 DO UPDATE
SET variable_value = EXCLUDED.variable_value,
    description = EXCLUDED.description,
    updated_at = CURRENT_TIMESTAMP;

-- ------------------------------------------------------------------------------
-- 外部 Paimon 生产环境
-- 与系统内置 rayflow-paimon Catalog 分离，连接独立生产 S3 服务。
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
VALUES (
  'paimon',
  's3://lakedata/rayflow-paimon',
  'filesystem',
  '{
    "type": "paimon",
    "s3.endpoint": "http://192.168.3.162:9010",
    "s3.access-key": "Uz1iKeHi0sUpwbKpXHLc",
    "s3.secret-key": "mGpL8vBvWmLfK8Z2mAUqPp70UQ4cozh5RrFFHqIK",
    "s3.path.style.access": "true",
    "fs.s3a.connection.timeout": "600",
    "fs.s3a.connection.maximum": "800"
  }',
  'ACTIVE',
  '外部 Paimon 生产 Catalog（192.168.3.162:9010）',
  :prod_tenant_id
)
ON CONFLICT (tenant_id, catalog_name) WHERE deleted = 0 DO UPDATE
SET warehouse = EXCLUDED.warehouse,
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
VALUES (
  'paimon-catalog',
  $paimon_catalog$
CREATE CATALOG paimon WITH (
  'type' = 'paimon',
  'warehouse' = 's3://lakedata/rayflow-paimon',
  's3.endpoint' = 'http://192.168.3.162:9010',
  's3.access-key' = 'Uz1iKeHi0sUpwbKpXHLc',
  's3.secret-key' = 'mGpL8vBvWmLfK8Z2mAUqPp70UQ4cozh5RrFFHqIK',
  'fs.s3a.connection.timeout' = '600',
  's3.path.style.access' = 'true',
  'fs.s3a.connection.maximum' = '800'
);

USE CATALOG paimon;
$paimon_catalog$,
  '外部 Paimon 生产 Catalog 变量：连接 192.168.3.162:9010。',
  :prod_tenant_id
)
ON CONFLICT (tenant_id, variable_name) WHERE deleted = 0 DO UPDATE
SET variable_value = EXCLUDED.variable_value,
    description = EXCLUDED.description,
    updated_at = CURRENT_TIMESTAMP;

-- ------------------------------------------------------------------------------
-- StarRocks 生产连接
-- ------------------------------------------------------------------------------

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
VALUES (
  'starrocks',
  '192.168.3.201',
  19030,
  'lab',
  'oWqzD8G3md',
  'scm',
  'UNTESTED',
  '生产 StarRocks 连接',
  :prod_tenant_id
)
ON CONFLICT (tenant_id, connection_name) WHERE deleted = 0 DO UPDATE
SET fe_address = EXCLUDED.fe_address,
    query_port = EXCLUDED.query_port,
    username = EXCLUDED.username,
    password = EXCLUDED.password,
    default_database = EXCLUDED.default_database,
    status = EXCLUDED.status,
    description = EXCLUDED.description,
    updated_at = CURRENT_TIMESTAMP;

-- ------------------------------------------------------------------------------
-- Debezium Connect 生产服务
-- ------------------------------------------------------------------------------

INSERT INTO rf_debezium_connector (
  connector_name,
  connect_url,
  status,
  description,
  tenant_id
)
VALUES (
  'debezium connect',
  'http://192.168.3.162:18083',
  'UNTESTED',
  '生产环境 Debezium / Kafka Connect 服务',
  :prod_tenant_id
)
ON CONFLICT (tenant_id, connector_name) WHERE deleted = 0 DO UPDATE
SET connect_url = EXCLUDED.connect_url,
    status = EXCLUDED.status,
    description = EXCLUDED.description,
    updated_at = CURRENT_TIMESTAMP;

-- ------------------------------------------------------------------------------
-- Kafka 生产集群
-- ------------------------------------------------------------------------------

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
  '192.168.3.162:9192,192.168.3.162:9292,192.168.3.162:9392',
  'PLAINTEXT',
  'UNTESTED',
  'ACTIVE',
  '生产环境 Kafka 集群',
  :prod_tenant_id
)
ON CONFLICT (tenant_id, cluster_name) WHERE deleted = 0 DO UPDATE
SET bootstrap_servers = EXCLUDED.bootstrap_servers,
    security_protocol = EXCLUDED.security_protocol,
    sasl_mechanism = NULL,
    username = NULL,
    password = NULL,
    connection_status = EXCLUDED.connection_status,
    status = EXCLUDED.status,
    description = EXCLUDED.description,
    updated_at = CURRENT_TIMESTAMP;

-- ------------------------------------------------------------------------------
-- 模型提供商
-- ------------------------------------------------------------------------------

UPDATE rf_model_provider_config
SET provider = 'openai_compatible',
    base_url = 'https://ai-gateway.dakewe.cn/v1',
    api_key = 'sk-jsB3VEmrnneMsb3OVhf9m6UMuC54xzT33ysQy6lSlZvMlUDL',
    default_model = 'Dakewe-Chat',
    models = 'Dakewe-Chat',
    enabled = 1,
    updated_at = CURRENT_TIMESTAMP,
    deleted = 0
WHERE tenant_id = :prod_tenant_id;

INSERT INTO rf_model_provider_config (
  provider, base_url, api_key, default_model, models, enabled, tenant_id
)
SELECT 'openai_compatible', 'https://ai-gateway.dakewe.cn/v1',
       'sk-jsB3VEmrnneMsb3OVhf9m6UMuC54xzT33ysQy6lSlZvMlUDL',
       'Dakewe-Chat', 'Dakewe-Chat', 1, :prod_tenant_id
WHERE NOT EXISTS (
  SELECT 1 FROM rf_model_provider_config WHERE tenant_id = :prod_tenant_id
);

-- ------------------------------------------------------------------------------
-- 镜像仓库
-- ------------------------------------------------------------------------------

UPDATE rf_image_registry_config
SET registry_url = 'http://192.168.103.162:8088',
    namespace_name = 'rayflow-prod',
    username = 'share',
    password = 'Share2026',
    enabled = 1,
    updated_at = CURRENT_TIMESTAMP,
    deleted = 0
WHERE tenant_id = :prod_tenant_id;

INSERT INTO rf_image_registry_config (
  registry_url, namespace_name, username, password, enabled, tenant_id
)
SELECT 'http://192.168.103.162:8088', 'rayflow-prod', 'share', 'Share2026', 1,
       :prod_tenant_id
WHERE NOT EXISTS (
  SELECT 1 FROM rf_image_registry_config WHERE tenant_id = :prod_tenant_id
);

-- ------------------------------------------------------------------------------
-- 生产 Standalone Session 运行时
-- jar_baseline=RUNTIME_MANAGED 表示 Standalone 运行时自行处理作业依赖。
-- ------------------------------------------------------------------------------

UPDATE rf_flink_cluster
SET
  cluster_type = 'standalone',
  deployment_mode = 'session',
  address = :'runtime_url',
  gateway_address = :'runtime_gateway_url',
  gateway_status = 'UNREACHABLE',
  status = 'RUNNING',
  flink_version = :'flink_version',
  jar_baseline = 'RUNTIME_MANAGED',
  namespace_name = NULL,
  service_account = NULL,
  image = NULL,
  image_pull_policy = NULL,
  service_exposure_type = NULL,
  kube_config_ref = NULL,
  pod_template = NULL,
  cluster_scope = 'TENANT',
  tenant_id = :prod_tenant_id,
  description = 'make setup-prod 初始化的生产 Standalone Session 运行时',
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE cluster_name = 'standalone'
  AND tenant_id = :prod_tenant_id;

INSERT INTO rf_flink_cluster (
  cluster_name,
  cluster_type,
  deployment_mode,
  address,
  gateway_address,
  gateway_status,
  status,
  flink_version,
  jar_baseline,
  cluster_scope,
  description,
  tenant_id
)
SELECT
  'standalone',
  'standalone',
  'session',
  :'runtime_url',
  :'runtime_gateway_url',
  'UNREACHABLE',
  'RUNNING',
  :'flink_version',
  'RUNTIME_MANAGED',
  'TENANT',
  'make setup-prod 初始化的生产 Standalone Session 运行时',
  :prod_tenant_id
WHERE NOT EXISTS (
  SELECT 1
  FROM rf_flink_cluster
  WHERE cluster_name = 'standalone'
    AND tenant_id = :prod_tenant_id
);

-- ------------------------------------------------------------------------------
-- 生产 Kubernetes Application 运行时
-- ------------------------------------------------------------------------------

UPDATE rf_flink_cluster
SET cluster_type = 'kubernetes',
    deployment_mode = 'application',
    address = NULL,
    gateway_address = NULL,
    gateway_status = 'NOT_CONFIGURED',
    status = 'UNTESTED',
    flink_version = :'flink_version',
    namespace_name = 'flink',
    service_account = 'flink',
    image = '192.168.103.162:8088/rayflow/flink:' || :'flink_version',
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
    env: "prod"
    flink: "true"
    dwd: "true"
    dws: "true"
    ads: "true"
  tolerations:
    - key: "env"
      operator: "Equal"
      value: "prod"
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
    cluster_scope = 'TENANT',
    tenant_id = :prod_tenant_id,
    description = 'make setup-prod 初始化的生产 Kubernetes Application 运行时，Checkpoint/Savepoint 使用 flink-points-pvc',
    updated_at = CURRENT_TIMESTAMP,
    deleted = 0
WHERE cluster_name = 'k8s'
  AND tenant_id = :prod_tenant_id;

INSERT INTO rf_flink_cluster (
  cluster_name, cluster_type, deployment_mode, address, gateway_address,
  gateway_status, status, flink_version, namespace_name, service_account,
  image, image_pull_policy, service_exposure_type, kube_config_ref, pod_template,
  default_parallelism, default_job_manager_memory, default_job_manager_cpu,
  default_task_manager_memory, default_task_manager_cpu, default_task_slots,
  checkpoint_dir, savepoint_dir, cluster_scope, description, tenant_id
)
SELECT
  'k8s', 'kubernetes', 'application', NULL, NULL,
  'NOT_CONFIGURED', 'UNTESTED', :'flink_version', 'flink', 'flink',
  '192.168.103.162:8088/rayflow/flink:' || :'flink_version', 'IfNotPresent', 'NODE_PORT', NULL,
  $pod_template$
apiVersion: v1
kind: Pod
metadata:
  name: pod-template
spec:
  nodeSelector:
    env: "prod"
    flink: "true"
    dwd: "true"
    dws: "true"
    ads: "true"
  tolerations:
    - key: "env"
      operator: "Equal"
      value: "prod"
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
  1, '1024Mi', 1, '1024Mi', 1, 1,
  'file:///mnt/points/checkpoints',
  'file:///mnt/points/savepoints',
  'TENANT',
  'make setup-prod 初始化的生产 Kubernetes Application 运行时，Checkpoint/Savepoint 使用 flink-points-pvc',
  :prod_tenant_id
WHERE NOT EXISTS (
  SELECT 1 FROM rf_flink_cluster
  WHERE cluster_name = 'k8s' AND tenant_id = :prod_tenant_id
);

-- CDC 节点池运行在生产 ODS 节点池，避免继承普通 k8s runtime 的 dwd/dws/ads 节点约束。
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
    env: "prod"
    flink: "true"
    ods: "true"
  tolerations:
    - key: "env"
      operator: "Equal"
      value: "prod"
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
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
FROM rf_flink_cluster AS source
WHERE target.cluster_name = 'k8s-cdc'
  AND target.tenant_id = :prod_tenant_id
  AND source.cluster_name = 'k8s'
  AND source.tenant_id = :prod_tenant_id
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
    env: "prod"
    flink: "true"
    ods: "true"
  tolerations:
    - key: "env"
      operator: "Equal"
      value: "prod"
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
  AND source.tenant_id = :prod_tenant_id
  AND source.deleted = 0
  AND NOT EXISTS (
    SELECT 1
    FROM rf_flink_cluster existing
    WHERE existing.cluster_name = 'k8s-cdc'
      AND existing.tenant_id = :prod_tenant_id
  );
