-- ==============================================================================
-- RayFlow 测试数据初始化脚本
-- 约束:
--   1. 仅允许初始化测试/示例数据
--   2. 禁止在本文件中维护表结构, 所有 DDL 必须通过 Flyway migration 维护
-- ==============================================================================

\set ON_ERROR_STOP on

-- ------------------------------------------------------------------------------
-- 默认组织
-- ------------------------------------------------------------------------------

INSERT INTO rf_tenant (tenant_name, tenant_slug, status, description)
SELECT '默认组织', 'default', 'ACTIVE', '系统初始化默认组织'
WHERE NOT EXISTS (
  SELECT 1
  FROM rf_tenant
  WHERE tenant_slug = 'default'
);

SELECT id AS default_tenant_id
FROM rf_tenant
WHERE tenant_slug = 'default'
LIMIT 1
\gset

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

UPDATE rf_variable
SET
  variable_name = 'rayflow-paimon-catalog',
  updated_at = CURRENT_TIMESTAMP
WHERE variable_name = 'paimon-catalog'
  AND description = 'Paimon Catalog 默认变量：用于 Flink SQL 作业内快速引入测试 Paimon Catalog'
  AND tenant_id = :default_tenant_id
  AND deleted = 0
  AND NOT EXISTS (
    SELECT 1
    FROM rf_variable v
    WHERE v.variable_name = 'rayflow-paimon-catalog'
      AND v.tenant_id = :default_tenant_id
      AND v.deleted = 0
  );

UPDATE rf_variable
SET
  deleted = 1,
  updated_at = CURRENT_TIMESTAMP
WHERE variable_name = 'paimon-catalog'
  AND description = 'Paimon Catalog 默认变量：用于 Flink SQL 作业内快速引入测试 Paimon Catalog'
  AND tenant_id = :default_tenant_id
  AND deleted = 0
  AND EXISTS (
    SELECT 1
    FROM rf_variable v
    WHERE v.variable_name = 'rayflow-paimon-catalog'
      AND v.tenant_id = :default_tenant_id
      AND v.deleted = 0
  );

UPDATE rf_variable
SET
  variable_value = $paimon_catalog$
CREATE CATALOG paimon WITH (
  'type' = 'paimon',
  'warehouse' = 's3://lakedata/paimon',
  's3.endpoint' = 'http://192.168.103.113:9000',
  's3.access-key' = 'yTaSTipLTvJY86qkJGEO',
  's3.secret-key' = 'SisnaqWR0uMxa52PjeZGq5HilQA1a3PRXDz4R8v4',
  's3.path.style.access' = 'true',
  's3.region' = 'us-east-1',
  'fs.s3a.connection.timeout' = '600',
  'fs.s3a.connection.maximum' = '800'
);

USE CATALOG paimon;
$paimon_catalog$,
  description = 'Paimon Catalog 默认变量：用于 Flink SQL 作业内快速引入测试 Paimon Catalog',
  tenant_id = :default_tenant_id,
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE variable_name = 'rayflow-paimon-catalog'
  AND tenant_id = :default_tenant_id;

INSERT INTO rf_variable (
  variable_name,
  variable_value,
  description,
  tenant_id
)
SELECT
  'rayflow-paimon-catalog',
  $paimon_catalog$
CREATE CATALOG paimon WITH (
  'type' = 'paimon',
  'warehouse' = 's3://lakedata/paimon',
  's3.endpoint' = 'http://192.168.103.113:9000',
  's3.access-key' = 'yTaSTipLTvJY86qkJGEO',
  's3.secret-key' = 'SisnaqWR0uMxa52PjeZGq5HilQA1a3PRXDz4R8v4',
  's3.path.style.access' = 'true',
  's3.region' = 'us-east-1',
  'fs.s3a.connection.timeout' = '600',
  'fs.s3a.connection.maximum' = '800'
);

USE CATALOG paimon;
$paimon_catalog$,
  'Paimon Catalog 默认变量：用于 Flink SQL 作业内快速引入测试 Paimon Catalog',
  :default_tenant_id
WHERE NOT EXISTS (
    SELECT 1
    FROM rf_variable v
    WHERE v.variable_name = 'rayflow-paimon-catalog'
      AND v.tenant_id = :default_tenant_id
  );

-- ------------------------------------------------------------------------------
-- Paimon Catalog
-- ------------------------------------------------------------------------------
UPDATE rf_paimon_catalog
SET
  warehouse = 's3://lakedata/paimon',
  metastore_type = 'filesystem',
  options = '{
    "type": "paimon",
    "s3.endpoint": "http://192.168.103.113:9000",
    "s3.access-key": "yTaSTipLTvJY86qkJGEO",
    "s3.secret-key": "SisnaqWR0uMxa52PjeZGq5HilQA1a3PRXDz4R8v4",
    "s3.path.style.access": "true",
    "s3.region": "us-east-1",
    "fs.s3a.connection.timeout": "600",
    "fs.s3a.connection.maximum": "800"
  }',
  status = 'ACTIVE',
  description = '测试 Paimon Catalog',
  tenant_id = :default_tenant_id,
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE catalog_name = 'paimon'
  AND tenant_id = :default_tenant_id;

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
  'paimon',
  's3://lakedata/paimon',
  'filesystem',
  '{
    "type": "paimon",
    "s3.endpoint": "http://192.168.103.113:9000",
    "s3.access-key": "yTaSTipLTvJY86qkJGEO",
    "s3.secret-key": "SisnaqWR0uMxa52PjeZGq5HilQA1a3PRXDz4R8v4",
    "s3.path.style.access": "true",
    "s3.region": "us-east-1",
    "fs.s3a.connection.timeout": "600",
    "fs.s3a.connection.maximum": "800"
  }',
  'ACTIVE',
  '测试 Paimon Catalog',
  :default_tenant_id
WHERE NOT EXISTS (
  SELECT 1
  FROM rf_paimon_catalog c
  WHERE c.catalog_name = 'paimon'
    AND c.tenant_id = :default_tenant_id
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
WHERE cluster_name = '内置'
  AND cluster_scope = 'PLATFORM'
LIMIT 1
\gset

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
-- Flink JAR 资源
-- ------------------------------------------------------------------------------
UPDATE rf_flink_jar_resource
SET
  deleted = 1,
  updated_at = CURRENT_TIMESTAMP
WHERE resource_name = 'rayflow-demo-connector'
  AND tenant_id = :default_tenant_id;

UPDATE rf_flink_jar_resource
SET
  resource_version = '1.4.2',
  compatible_flink_version = '2.x',
  storage_uri = 's3://rayflow-artifacts/flink-jars/default/paimon-flink-action/1.4.2/paimon-flink-action-1.4.2.jar',
  checksum = 'c80d35e66e385043a275e1f8f6901f2f29296ba5d639fd5dbfee9a57b9210dc9',
  status = 'ACTIVE',
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE resource_name = 'paimon-flink-action'
  AND tenant_id = :default_tenant_id;

INSERT INTO rf_flink_jar_resource (
  resource_name,
  resource_version,
  compatible_flink_version,
  storage_uri,
  checksum,
  status,
  tenant_id
)
SELECT
  'paimon-flink-action',
  '1.4.2',
  '2.x',
  's3://rayflow-artifacts/flink-jars/default/paimon-flink-action/1.4.2/paimon-flink-action-1.4.2.jar',
  'c80d35e66e385043a275e1f8f6901f2f29296ba5d639fd5dbfee9a57b9210dc9',
  'ACTIVE',
  :default_tenant_id
WHERE NOT EXISTS (
  SELECT 1
  FROM rf_flink_jar_resource r
  WHERE r.resource_name = 'paimon-flink-action'
    AND r.tenant_id = :default_tenant_id
);

-- ------------------------------------------------------------------------------
-- Flink 作业
-- ------------------------------------------------------------------------------

-- Demo: datagen source 写入 blackhole sink
UPDATE rf_flink_job
SET
  cluster_id = :platform_cluster_id,
  job_type = 'SQL',
  runtime_mode = 'STREAMING',
  job_group = 'demo/streaming',
  execution_mode = 'standalone',
  status = 'CREATED',
  content = $$
CREATE TEMPORARY TABLE demo_source (
  id BIGINT,
  name STRING
) WITH (
  'connector' = 'datagen',
  'rows-per-second' = '${demo_rows_per_second}',
  'fields.id.kind' = 'sequence',
  'fields.id.start' = '1',
  'fields.id.end' = '1000000',
  'fields.name.length' = '8'
);

CREATE TEMPORARY TABLE demo_sink (
  id BIGINT,
  name STRING
) WITH (
  'connector' = 'blackhole'
);

INSERT INTO demo_sink
SELECT id, name
FROM demo_source;
$$,
  args = '',
  flink_config = $$
{
  "execution.checkpointing.interval": "10s",
  "execution.checkpointing.mode": "EXACTLY_ONCE",
  "state.checkpoints.dir": "s3://rayflow-artifacts/checkpoints/flink-sql-datagen-demo",
  "pipeline.operator-chaining": "true"
}
$$,
  doc_url = 'https://flink.apache.org/',
  parallelism = 2,
  savepoint_path = NULL,
  description = '最小 Flink SQL 测试任务：datagen source 写入 blackhole sink',
  job_tags = 'demo,streaming,datagen',
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE job_name = 'flink-sql-datagen-demo'
  AND tenant_id = :default_tenant_id;

INSERT INTO rf_flink_job (
  job_name,
  job_group,
  job_type,
  runtime_mode,
  execution_mode,
  cluster_id,
  status,
  content,
  args,
  flink_config,
  parallelism,
  description,
  job_tags,
  doc_url,
  tenant_id
)
SELECT
  'flink-sql-datagen-demo',
  'demo/streaming',
  'SQL',
  'STREAMING',
  'standalone',
  :platform_cluster_id,
  'CREATED',
  $$
CREATE TEMPORARY TABLE demo_source (
  id BIGINT,
  name STRING
) WITH (
  'connector' = 'datagen',
  'rows-per-second' = '${demo_rows_per_second}',
  'fields.id.kind' = 'sequence',
  'fields.id.start' = '1',
  'fields.id.end' = '1000000',
  'fields.name.length' = '8'
);

CREATE TEMPORARY TABLE demo_sink (
  id BIGINT,
  name STRING
) WITH (
  'connector' = 'blackhole'
);

INSERT INTO demo_sink
SELECT id, name
FROM demo_source;
$$,
  '',
  $$
{
  "execution.checkpointing.interval": "10s",
  "execution.checkpointing.mode": "EXACTLY_ONCE",
  "state.checkpoints.dir": "s3://rayflow-artifacts/checkpoints/flink-sql-datagen-demo",
  "pipeline.operator-chaining": "true"
}
$$,
  2,
  '最小 Flink SQL 测试任务：datagen source 写入 blackhole sink',
  'demo,streaming,datagen',
  'https://flink.apache.org/',
  :default_tenant_id
WHERE NOT EXISTS (
    SELECT 1
    FROM rf_flink_job j
    WHERE j.job_name = 'flink-sql-datagen-demo'
      AND j.tenant_id = :default_tenant_id
  );

-- Demo: SELECT 查询预览
UPDATE rf_flink_job
SET
  cluster_id = :platform_cluster_id,
  job_type = 'SQL',
  runtime_mode = 'STREAMING',
  job_group = 'demo/streaming',
  submit_type = 'REST',
  execution_mode = 'standalone',
  status = 'CREATED',
  content = $$
-- Flink SQL 交互式查询 Demo 任务
-- 点击编辑器查询按钮，采样查看实时产生的数据。

CREATE TEMPORARY TABLE order_source (
  order_id BIGINT,
  user_id INT,
  amount DOUBLE,
  order_time TIMESTAMP(3)
) WITH (
  'connector' = 'datagen',
  'rows-per-second' = '2',
  'fields.order_id.kind' = 'sequence',
  'fields.order_id.start' = '1',
  'fields.order_id.end' = '1000000',
  'fields.user_id.min' = '1000',
  'fields.user_id.max' = '9999',
  'fields.amount.min' = '10.0',
  'fields.amount.max' = '500.0'
);

SELECT
  order_id,
  user_id,
  amount,
  DATE_FORMAT(order_time, 'yyyy-MM-dd HH:mm:ss') AS formatted_time
FROM order_source;
$$,
  args = '',
  flink_config = $$
{
  "pipeline.name": "rayflow-select-preview-demo",
  "table.exec.resource.default-parallelism": "1",
  "pipeline.operator-chaining": "false"
}
$$,
  parallelism = 1,
  savepoint_path = NULL,
  description = 'Flink SQL 查询 Demo：datagen 数据源实时 select 结果展示',
  job_tags = 'demo,streaming,preview',
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE job_name = 'flink-sql-select-preview-demo'
  AND tenant_id = :default_tenant_id;

INSERT INTO rf_flink_job (
  job_name,
  job_group,
  job_type,
  runtime_mode,
  execution_mode,
  cluster_id,
  submit_type,
  status,
  content,
  args,
  flink_config,
  parallelism,
  description,
  job_tags,
  tenant_id
)
SELECT
  'flink-sql-select-preview-demo',
  'demo/streaming',
  'SQL',
  'STREAMING',
  'standalone',
  :platform_cluster_id,
  'REST',
  'CREATED',
  $$
-- Flink SQL 交互式查询 Demo 任务
-- 点击编辑器查询按钮，采样查看实时产生的数据。

CREATE TEMPORARY TABLE order_source (
  order_id BIGINT,
  user_id INT,
  amount DOUBLE,
  order_time TIMESTAMP(3)
) WITH (
  'connector' = 'datagen',
  'rows-per-second' = '2',
  'fields.order_id.kind' = 'sequence',
  'fields.order_id.start' = '1',
  'fields.order_id.end' = '1000000',
  'fields.user_id.min' = '1000',
  'fields.user_id.max' = '9999',
  'fields.amount.min' = '10.0',
  'fields.amount.max' = '500.0'
);

SELECT
  order_id,
  user_id,
  amount,
  DATE_FORMAT(order_time, 'yyyy-MM-dd HH:mm:ss') AS formatted_time
FROM order_source;
$$,
  '',
  $$
{
  "pipeline.name": "rayflow-select-preview-demo",
  "table.exec.resource.default-parallelism": "1",
  "pipeline.operator-chaining": "false"
}
$$,
  1,
  'Flink SQL 查询 Demo：datagen 数据源实时 select 结果展示',
  'demo,streaming,preview',
  :default_tenant_id
WHERE NOT EXISTS (
    SELECT 1
    FROM rf_flink_job j
    WHERE j.job_name = 'flink-sql-select-preview-demo'
      AND j.tenant_id = :default_tenant_id
  );

-- Demo: SQL 检查失败示例
UPDATE rf_flink_job
SET
  cluster_id = :platform_cluster_id,
  job_type = 'SQL',
  runtime_mode = 'STREAMING',
  job_group = 'demo/check',
  submit_type = 'REST',
  execution_mode = 'standalone',
  status = 'CREATED',
  content = $$
-- SQL 检查失败示例
-- 点击编辑器「检查」按钮，内置 Flink SQL Gateway 会在 EXPLAIN INSERT 阶段报错。
-- 失败原因：INSERT SELECT 引用了 demo_check_source 中不存在的 missing_amount 字段。

CREATE TEMPORARY TABLE demo_check_source (
  order_id BIGINT,
  user_id INT,
  amount DOUBLE
) WITH (
  'connector' = 'datagen',
  'rows-per-second' = '1',
  'fields.order_id.kind' = 'sequence',
  'fields.order_id.start' = '1',
  'fields.order_id.end' = '1000',
  'fields.user_id.min' = '100',
  'fields.user_id.max' = '999',
  'fields.amount.min' = '1.0',
  'fields.amount.max' = '100.0'
);

CREATE TEMPORARY TABLE demo_check_sink (
  order_id BIGINT,
  missing_amount DOUBLE
) WITH (
  'connector' = 'blackhole'
);

INSERT INTO demo_check_sink
SELECT
  order_id,
  missing_amount
FROM demo_check_source;
$$,
  args = '',
  flink_config = $$
{
  "pipeline.name": "rayflow-check-error-demo",
  "table.exec.resource.default-parallelism": "1"
}
$$,
  parallelism = 1,
  savepoint_path = NULL,
  description = 'SQL 检查失败示例：引用不存在字段，用于验证检查面板错误提示',
  job_tags = 'demo,check,error',
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE job_name = 'flink-sql-check-error-demo'
  AND tenant_id = :default_tenant_id;

INSERT INTO rf_flink_job (
  job_name,
  job_group,
  job_type,
  runtime_mode,
  execution_mode,
  cluster_id,
  submit_type,
  status,
  content,
  args,
  flink_config,
  parallelism,
  description,
  job_tags,
  tenant_id
)
SELECT
  'flink-sql-check-error-demo',
  'demo/check',
  'SQL',
  'STREAMING',
  'standalone',
  :platform_cluster_id,
  'REST',
  'CREATED',
  $$
-- SQL 检查失败示例
-- 点击编辑器「检查」按钮，内置 Flink SQL Gateway 会在 EXPLAIN INSERT 阶段报错。
-- 失败原因：INSERT SELECT 引用了 demo_check_source 中不存在的 missing_amount 字段。

CREATE TEMPORARY TABLE demo_check_source (
  order_id BIGINT,
  user_id INT,
  amount DOUBLE
) WITH (
  'connector' = 'datagen',
  'rows-per-second' = '1',
  'fields.order_id.kind' = 'sequence',
  'fields.order_id.start' = '1',
  'fields.order_id.end' = '1000',
  'fields.user_id.min' = '100',
  'fields.user_id.max' = '999',
  'fields.amount.min' = '1.0',
  'fields.amount.max' = '100.0'
);

CREATE TEMPORARY TABLE demo_check_sink (
  order_id BIGINT,
  missing_amount DOUBLE
) WITH (
  'connector' = 'blackhole'
);

INSERT INTO demo_check_sink
SELECT
  order_id,
  missing_amount
FROM demo_check_source;
$$,
  '',
  $$
{
  "pipeline.name": "rayflow-check-error-demo",
  "table.exec.resource.default-parallelism": "1"
}
$$,
  1,
  'SQL 检查失败示例：引用不存在字段，用于验证检查面板错误提示',
  'demo,check,error',
  :default_tenant_id
WHERE NOT EXISTS (
    SELECT 1
    FROM rf_flink_job j
    WHERE j.job_name = 'flink-sql-check-error-demo'
      AND j.tenant_id = :default_tenant_id
  );

-- Demo: K8s Application SQL 镜像发布示例
UPDATE rf_flink_job
SET
  cluster_id = :flink_k8s_application_cluster_id,
  job_type = 'SQL',
  runtime_mode = 'STREAMING',
  job_group = 'demo/k8s',
  submit_type = 'K8S_APPLICATION',
  execution_mode = 'k8s-application',
  application_image = NULL,
  jar_uri = NULL,
  main_class = 'com.rayflow.flink.sqlrunner.RayFlowSqlRunner',
  args = '',
  status = 'CREATED',
  publish_status = 'UNPUBLISHED',
  content = $$
CREATE TEMPORARY TABLE k8s_demo_source (
  id BIGINT,
  name STRING
) WITH (
  'connector' = 'datagen',
  'rows-per-second' = '10000',
  'fields.id.kind' = 'sequence',
  'fields.id.start' = '1',
  'fields.id.end' = '1000000',
  'fields.name.length' = '8'
);

CREATE TEMPORARY TABLE k8s_demo_sink (
  id BIGINT,
  name STRING
) WITH (
  'connector' = 'blackhole'
);

INSERT INTO k8s_demo_sink
SELECT id, name
FROM k8s_demo_source;
$$,
  flink_config = $$
{
  "pipeline.name": "flink-k8s-sql-datagen-demo",
  "execution.checkpointing.interval": "30s"
}
$$,
  parallelism = 1,
  savepoint_path = NULL,
  description = 'K8s Application SQL 镜像发布示例：发布版本时构建并推送作业镜像，运行阶段后续对接 FlinkDeployment',
  job_tags = 'demo,k8s,streaming,image',
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE job_name = 'flink-k8s-sql-datagen-demo'
  AND tenant_id = :default_tenant_id;

INSERT INTO rf_flink_job (
  job_name,
  job_group,
  job_type,
  runtime_mode,
  execution_mode,
  cluster_id,
  submit_type,
  main_class,
  status,
  publish_status,
  content,
  args,
  flink_config,
  parallelism,
  description,
  job_tags,
  tenant_id
)
SELECT
  'flink-k8s-sql-datagen-demo',
  'demo/k8s',
  'SQL',
  'STREAMING',
  'k8s-application',
  :flink_k8s_application_cluster_id,
  'K8S_APPLICATION',
  'com.rayflow.flink.sqlrunner.RayFlowSqlRunner',
  'CREATED',
  'UNPUBLISHED',
  $$
CREATE TEMPORARY TABLE k8s_demo_source (
  id BIGINT,
  name STRING
) WITH (
  'connector' = 'datagen',
  'rows-per-second' = '10000',
  'fields.id.kind' = 'sequence',
  'fields.id.start' = '1',
  'fields.id.end' = '1000000',
  'fields.name.length' = '8'
);

CREATE TEMPORARY TABLE k8s_demo_sink (
  id BIGINT,
  name STRING
) WITH (
  'connector' = 'blackhole'
);

INSERT INTO k8s_demo_sink
SELECT id, name
FROM k8s_demo_source;
$$,
  '',
  $$
{
  "pipeline.name": "flink-k8s-sql-datagen-demo",
  "execution.checkpointing.interval": "30s"
}
$$,
  1,
  'K8s Application SQL 镜像发布示例：发布版本时构建并推送作业镜像，运行阶段后续对接 FlinkDeployment',
  'demo,k8s,streaming,image',
  :default_tenant_id
WHERE NOT EXISTS (
    SELECT 1
    FROM rf_flink_job j
    WHERE j.job_name = 'flink-k8s-sql-datagen-demo'
      AND j.tenant_id = :default_tenant_id
  );

-- Demo: K8s Application SQL 批任务完成状态示例
UPDATE rf_flink_job
SET
  cluster_id = :flink_k8s_application_cluster_id,
  job_type = 'SQL',
  runtime_mode = 'BATCH',
  job_group = 'demo/k8s',
  submit_type = 'K8S_APPLICATION',
  execution_mode = 'k8s-application',
  application_image = NULL,
  jar_uri = NULL,
  main_class = 'com.rayflow.flink.sqlrunner.RayFlowSqlRunner',
  args = '',
  status = 'CREATED',
  publish_status = 'UNPUBLISHED',
  content = $$
SET 'execution.runtime-mode' = 'batch';

CREATE TEMPORARY TABLE k8s_batch_demo_source (
  id BIGINT,
  name STRING
) WITH (
  'connector' = 'datagen',
  'number-of-rows' = '100000',
  'rows-per-second' = '10000',
  'fields.id.kind' = 'sequence',
  'fields.id.start' = '1',
  'fields.id.end' = '100000',
  'fields.name.length' = '8'
);

CREATE TEMPORARY TABLE k8s_batch_demo_sink (
  id BIGINT,
  name STRING
) WITH (
  'connector' = 'blackhole'
);

INSERT INTO k8s_batch_demo_sink
SELECT id, name
FROM k8s_batch_demo_source;
$$,
  flink_config = $$
{
  "pipeline.name": "flink-k8s-sql-datagen-batch-demo"
}
$$,
  parallelism = 1,
  savepoint_path = NULL,
  description = 'K8s Application SQL 批任务示例：10 万条有界 Datagen 数据处理完成后进入 FINISHED',
  job_tags = 'demo,k8s,batch,image',
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE job_name = 'flink-k8s-sql-datagen-batch-demo'
  AND tenant_id = :default_tenant_id;

INSERT INTO rf_flink_job (
  job_name,
  job_group,
  job_type,
  runtime_mode,
  execution_mode,
  cluster_id,
  submit_type,
  main_class,
  status,
  publish_status,
  content,
  args,
  flink_config,
  parallelism,
  description,
  job_tags,
  tenant_id
)
SELECT
  'flink-k8s-sql-datagen-batch-demo',
  'demo/k8s',
  'SQL',
  'BATCH',
  'k8s-application',
  :flink_k8s_application_cluster_id,
  'K8S_APPLICATION',
  'com.rayflow.flink.sqlrunner.RayFlowSqlRunner',
  'CREATED',
  'UNPUBLISHED',
  $$
SET 'execution.runtime-mode' = 'batch';

CREATE TEMPORARY TABLE k8s_batch_demo_source (
  id BIGINT,
  name STRING
) WITH (
  'connector' = 'datagen',
  'number-of-rows' = '100000',
  'rows-per-second' = '10000',
  'fields.id.kind' = 'sequence',
  'fields.id.start' = '1',
  'fields.id.end' = '100000',
  'fields.name.length' = '8'
);

CREATE TEMPORARY TABLE k8s_batch_demo_sink (
  id BIGINT,
  name STRING
) WITH (
  'connector' = 'blackhole'
);

INSERT INTO k8s_batch_demo_sink
SELECT id, name
FROM k8s_batch_demo_source;
$$,
  '',
  $$
{
  "pipeline.name": "flink-k8s-sql-datagen-batch-demo"
}
$$,
  1,
  'K8s Application SQL 批任务示例：10 万条有界 Datagen 数据处理完成后进入 FINISHED',
  'demo,k8s,batch,image',
  :default_tenant_id
WHERE NOT EXISTS (
    SELECT 1
    FROM rf_flink_job j
    WHERE j.job_name = 'flink-k8s-sql-datagen-batch-demo'
      AND j.tenant_id = :default_tenant_id
  );

-- Demo: Paimon 批任务最小示例
UPDATE rf_flink_job
SET
  cluster_id = :platform_cluster_id,
  job_type = 'SQL',
  runtime_mode = 'BATCH',
  job_group = 'demo/paimon',
  submit_type = 'REST',
  execution_mode = 'standalone',
  status = 'CREATED',
  content = $$
-- Paimon 批任务最小示例：datagen 有界数据写入 Paimon 主键表。
-- 运行前请确认内置 Flink 的 lib 已包含 paimon-flink-2.2-1.4.2.jar 及 S3/Hadoop 依赖。
SET 'execution.runtime-mode' = 'batch';

${rayflow-paimon-catalog}

CREATE DATABASE IF NOT EXISTS rayflow_demo;

USE rayflow_demo;

CREATE TABLE IF NOT EXISTS paimon_batch_word_count (
  word STRING PRIMARY KEY NOT ENFORCED,
  cnt BIGINT
);

CREATE TEMPORARY TABLE word_source (
  word STRING
) WITH (
  'connector' = 'datagen',
  'number-of-rows' = '20',
  'fields.word.length' = '1'
);

INSERT INTO paimon_batch_word_count
SELECT
  word,
  COUNT(*) AS cnt
FROM word_source
GROUP BY word;
$$,
  args = '',
  flink_config = $$
{
  "pipeline.name": "paimon-batch-word-count-demo",
  "table.exec.resource.default-parallelism": "1"
}
$$,
  parallelism = 1,
  savepoint_path = NULL,
  description = 'Paimon 批任务最小示例：使用内置运行时，将 datagen 有界数据写入 Paimon word_count 表',
  job_tags = 'demo,batch,paimon',
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE job_name = 'paimon-batch-word-count-demo'
  AND tenant_id = :default_tenant_id;

INSERT INTO rf_flink_job (
  job_name,
  job_group,
  job_type,
  runtime_mode,
  execution_mode,
  cluster_id,
  submit_type,
  status,
  content,
  args,
  flink_config,
  parallelism,
  description,
  job_tags,
  tenant_id
)
SELECT
  'paimon-batch-word-count-demo',
  'demo/paimon',
  'SQL',
  'BATCH',
  'standalone',
  :platform_cluster_id,
  'REST',
  'CREATED',
  $$
-- Paimon 批任务最小示例：datagen 有界数据写入 Paimon 主键表。
-- 运行前请确认内置 Flink 的 lib 已包含 paimon-flink-2.2-1.4.2.jar 及 S3/Hadoop 依赖。
SET 'execution.runtime-mode' = 'batch';

${rayflow-paimon-catalog}

CREATE DATABASE IF NOT EXISTS rayflow_demo;

USE rayflow_demo;

CREATE TABLE IF NOT EXISTS paimon_batch_word_count (
  word STRING PRIMARY KEY NOT ENFORCED,
  cnt BIGINT
);

CREATE TEMPORARY TABLE word_source (
  word STRING
) WITH (
  'connector' = 'datagen',
  'number-of-rows' = '20',
  'fields.word.length' = '1'
);

INSERT INTO paimon_batch_word_count
SELECT
  word,
  COUNT(*) AS cnt
FROM word_source
GROUP BY word;
$$,
  '',
  $$
{
  "pipeline.name": "paimon-batch-word-count-demo",
  "table.exec.resource.default-parallelism": "1"
}
$$,
  1,
  'Paimon 批任务最小示例：使用内置运行时，将 datagen 有界数据写入 Paimon word_count 表',
  'demo,batch,paimon',
  :default_tenant_id
WHERE NOT EXISTS (
    SELECT 1
    FROM rf_flink_job j
    WHERE j.job_name = 'paimon-batch-word-count-demo'
      AND j.tenant_id = :default_tenant_id
  );

-- ==============================================================================
-- 编排运行真实作业 1: ods-user-log-sync (ODS层 日志批采集入湖)
-- ==============================================================================
UPDATE rf_flink_job
SET
  cluster_id = :platform_cluster_id,
  job_type = 'SQL',
  runtime_mode = 'BATCH',
  job_group = 'demo/batch/scheduler',
  execution_mode = 'standalone',
  status = 'CREATED',
  content = $$
-- ods-user-log-sync: 批采集用户访问日志数据并同步至 ODS
CREATE TEMPORARY TABLE user_activity_source (
  user_id STRING,
  behavior STRING,
  item_id BIGINT,
  category_id INT,
  timestamp_ms BIGINT
) WITH (
  'connector' = 'datagen',
  'number-of-rows' = '60',
  'rows-per-second' = '10',
  'fields.user_id.length' = '6',
  'fields.behavior.length' = '8'
);

CREATE TEMPORARY TABLE ods_user_log_sink (
  user_id STRING,
  behavior STRING,
  item_id BIGINT,
  category_id INT,
  event_time TIMESTAMP(3)
) WITH (
  'connector' = 'blackhole'
);

INSERT INTO ods_user_log_sink
SELECT 
  user_id, 
  behavior, 
  item_id, 
  category_id, 
  TO_TIMESTAMP(FROM_UNIXTIME(timestamp_ms / 1000))
FROM user_activity_source;
$$,
  args = '',
  flink_config = $$
{
  "pipeline.name": "ods-user-log-sync",
  "execution.checkpointing.interval": "60s",
  "state.checkpoints.dir": "s3://rayflow-artifacts/checkpoints/ods-user-log-sync"
}
$$,
  parallelism = 2,
  savepoint_path = NULL,
  description = '批任务 - 编排链源头：ods-user-log-sync - 批采集日志并同步 ODS，约 6 秒完成',
  job_tags = 'demo,batch,scheduler,ods',
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE job_name = 'ods-user-log-sync'
  AND tenant_id = :default_tenant_id;

INSERT INTO rf_flink_job (
  job_name,
  job_group,
  job_type,
  runtime_mode,
  execution_mode,
  cluster_id,
  status,
  content,
  args,
  flink_config,
  parallelism,
  description,
  job_tags,
  tenant_id
)
SELECT
  'ods-user-log-sync',
  'demo/batch/scheduler',
  'SQL',
  'BATCH',
  'standalone',
  :platform_cluster_id,
  'CREATED',
  $$
-- ods-user-log-sync: 批采集用户访问日志数据并同步至 ODS
CREATE TEMPORARY TABLE user_activity_source (
  user_id STRING,
  behavior STRING,
  item_id BIGINT,
  category_id INT,
  timestamp_ms BIGINT
) WITH (
  'connector' = 'datagen',
  'number-of-rows' = '60',
  'rows-per-second' = '10',
  'fields.user_id.length' = '6',
  'fields.behavior.length' = '8'
);

CREATE TEMPORARY TABLE ods_user_log_sink (
  user_id STRING,
  behavior STRING,
  item_id BIGINT,
  category_id INT,
  event_time TIMESTAMP(3)
) WITH (
  'connector' = 'blackhole'
);

INSERT INTO ods_user_log_sink
SELECT 
  user_id, 
  behavior, 
  item_id, 
  category_id, 
  TO_TIMESTAMP(FROM_UNIXTIME(timestamp_ms / 1000))
FROM user_activity_source;
$$,
  '',
  $$
{
  "pipeline.name": "ods-user-log-sync",
  "execution.checkpointing.interval": "60s",
  "state.checkpoints.dir": "s3://rayflow-artifacts/checkpoints/ods-user-log-sync"
}
$$,
  2,
  '批任务 - 编排链源头：ods-user-log-sync - 批采集日志并同步 ODS，约 6 秒完成',
  'demo,batch,scheduler,ods',
  :default_tenant_id
WHERE NOT EXISTS (
    SELECT 1
    FROM rf_flink_job j
    WHERE j.job_name = 'ods-user-log-sync'
      AND j.tenant_id = :default_tenant_id
  );

-- ==============================================================================
-- 编排运行真实作业 2: dwd-click-event-cleanup (DWD层 日志批清洗明细)
-- ==============================================================================
UPDATE rf_flink_job
SET
  cluster_id = :platform_cluster_id,
  job_type = 'SQL',
  runtime_mode = 'BATCH',
  job_group = 'demo/batch/scheduler',
  execution_mode = 'standalone',
  status = 'CREATED',
  content = $$
-- dwd-click-event-cleanup: 批清洗 ODS 原始日志，剔除空用户与非点击事件
CREATE TEMPORARY TABLE ods_user_log_source (
  user_id STRING,
  behavior STRING,
  item_id BIGINT,
  category_id INT,
  event_time TIMESTAMP(3)
) WITH (
  'connector' = 'datagen',
  'number-of-rows' = '120',
  'rows-per-second' = '10'
);

CREATE TEMPORARY TABLE dwd_click_event_sink (
  user_id STRING,
  item_id BIGINT,
  category_id INT,
  action_time TIMESTAMP(3)
) WITH (
  'connector' = 'blackhole'
);

INSERT INTO dwd_click_event_sink
SELECT 
  TRIM(user_id), 
  item_id, 
  category_id, 
  event_time
FROM ods_user_log_source
WHERE user_id IS NOT NULL AND behavior = 'click';
$$,
  args = '',
  flink_config = $$
{
  "pipeline.name": "dwd-click-event-cleanup",
  "restart-strategy.type": "fixed-delay",
  "restart-strategy.fixed-delay.attempts": "3",
  "restart-strategy.fixed-delay.delay": "10s"
}
$$,
  parallelism = 2,
  savepoint_path = NULL,
  description = '批任务 - 编排链中游：dwd-click-event-cleanup - 批清洗 ODS 日志明细，约 12 秒完成',
  job_tags = 'demo,batch,scheduler,dwd',
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE job_name = 'dwd-click-event-cleanup'
  AND tenant_id = :default_tenant_id;

INSERT INTO rf_flink_job (
  job_name,
  job_group,
  job_type,
  runtime_mode,
  execution_mode,
  cluster_id,
  status,
  content,
  args,
  flink_config,
  parallelism,
  description,
  job_tags,
  tenant_id
)
SELECT
  'dwd-click-event-cleanup',
  'demo/batch/scheduler',
  'SQL',
  'BATCH',
  'standalone',
  :platform_cluster_id,
  'CREATED',
  $$
-- dwd-click-event-cleanup: 批清洗 ODS 原始日志，剔除空用户与非点击事件
CREATE TEMPORARY TABLE ods_user_log_source (
  user_id STRING,
  behavior STRING,
  item_id BIGINT,
  category_id INT,
  event_time TIMESTAMP(3)
) WITH (
  'connector' = 'datagen',
  'number-of-rows' = '120',
  'rows-per-second' = '10'
);

CREATE TEMPORARY TABLE dwd_click_event_sink (
  user_id STRING,
  item_id BIGINT,
  category_id INT,
  action_time TIMESTAMP(3)
) WITH (
  'connector' = 'blackhole'
);

INSERT INTO dwd_click_event_sink
SELECT 
  TRIM(user_id), 
  item_id, 
  category_id, 
  event_time
FROM ods_user_log_source
WHERE user_id IS NOT NULL AND behavior = 'click';
$$,
  '',
  $$
{
  "pipeline.name": "dwd-click-event-cleanup",
  "restart-strategy.type": "fixed-delay",
  "restart-strategy.fixed-delay.attempts": "3",
  "restart-strategy.fixed-delay.delay": "10s"
}
$$,
  2,
  '批任务 - 编排链中游：dwd-click-event-cleanup - 批清洗 ODS 日志明细，约 12 秒完成',
  'demo,batch,scheduler,dwd',
  :default_tenant_id
WHERE NOT EXISTS (
    SELECT 1
    FROM rf_flink_job j
    WHERE j.job_name = 'dwd-click-event-cleanup'
      AND j.tenant_id = :default_tenant_id
  );

-- ==============================================================================
-- 编排运行真实作业 3: dws-user-behavior-hourly (DWS层 日志批聚合指标)
-- ==============================================================================
UPDATE rf_flink_job
SET
  cluster_id = :platform_cluster_id,
  job_type = 'SQL',
  runtime_mode = 'BATCH',
  job_group = 'demo/batch/scheduler',
  execution_mode = 'standalone',
  status = 'CREATED',
  content = $$
-- dws-user-behavior-hourly: 批聚合用户的点击频率，构建 DWS 聚合层
CREATE TEMPORARY TABLE dwd_click_event_source (
  user_id STRING,
  item_id BIGINT,
  category_id INT,
  action_time TIMESTAMP(3)
) WITH (
  'connector' = 'datagen',
  'number-of-rows' = '180',
  'rows-per-second' = '10'
);

CREATE TEMPORARY TABLE dws_user_behavior_sink (
  category_id INT,
  click_count BIGINT
) WITH (
  'connector' = 'blackhole'
);

INSERT INTO dws_user_behavior_sink
SELECT 
  category_id,
  COUNT(user_id) AS click_count
FROM dwd_click_event_source
GROUP BY category_id;
$$,
  args = '',
  flink_config = $$
{
  "pipeline.name": "dws-user-behavior-hourly",
  "table.exec.resource.default-parallelism": "2",
  "pipeline.operator-chaining": "true"
}
$$,
  parallelism = 2,
  savepoint_path = NULL,
  description = '批任务 - 编排链终端：dws-user-behavior-hourly - 批聚合用户点击指标，约 18 秒完成',
  job_tags = 'demo,batch,scheduler,dws',
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE job_name = 'dws-user-behavior-hourly'
  AND tenant_id = :default_tenant_id;

INSERT INTO rf_flink_job (
  job_name,
  job_group,
  job_type,
  runtime_mode,
  execution_mode,
  cluster_id,
  status,
  content,
  args,
  flink_config,
  parallelism,
  description,
  job_tags,
  tenant_id
)
SELECT
  'dws-user-behavior-hourly',
  'demo/batch/scheduler',
  'SQL',
  'BATCH',
  'standalone',
  :platform_cluster_id,
  'CREATED',
  $$
-- dws-user-behavior-hourly: 批聚合用户的点击频率，构建 DWS 聚合层
CREATE TEMPORARY TABLE dwd_click_event_source (
  user_id STRING,
  item_id BIGINT,
  category_id INT,
  action_time TIMESTAMP(3)
) WITH (
  'connector' = 'datagen',
  'number-of-rows' = '180',
  'rows-per-second' = '10'
);

CREATE TEMPORARY TABLE dws_user_behavior_sink (
  category_id INT,
  click_count BIGINT
) WITH (
  'connector' = 'blackhole'
);

INSERT INTO dws_user_behavior_sink
SELECT 
  category_id,
  COUNT(user_id) AS click_count
FROM dwd_click_event_source
GROUP BY category_id;
$$,
  '',
  $$
{
  "pipeline.name": "dws-user-behavior-hourly",
  "table.exec.resource.default-parallelism": "2",
  "pipeline.operator-chaining": "true"
}
$$,
  2,
  '批任务 - 编排链终端：dws-user-behavior-hourly - 批聚合用户点击指标，约 18 秒完成',
  'demo,batch,scheduler,dws',
  :default_tenant_id
WHERE NOT EXISTS (
    SELECT 1
    FROM rf_flink_job j
    WHERE j.job_name = 'dws-user-behavior-hourly'
      AND j.tenant_id = :default_tenant_id
  );

DELETE FROM rf_flink_job_version v
USING rf_flink_job j
WHERE v.job_id = j.id
  AND j.tenant_id = :default_tenant_id
  AND j.job_name IN (
    'flink-sql-datagen-demo',
    'flink-sql-select-preview-demo',
    'paimon-batch-word-count-demo',
    'ods-user-log-sync',
    'dwd-click-event-cleanup',
    'dws-user-behavior-hourly'
  );

UPDATE rf_flink_job
SET publish_status = 'PUBLISHED'
WHERE tenant_id = :default_tenant_id
  AND job_name IN (
    'flink-sql-datagen-demo',
    'flink-sql-select-preview-demo',
    'paimon-batch-word-count-demo',
    'ods-user-log-sync',
    'dwd-click-event-cleanup',
    'dws-user-behavior-hourly'
  );

INSERT INTO rf_flink_job_version (
  job_id,
  version_no,
  version_name,
  snapshot_json,
  remark,
  tenant_id,
  created_by
)
SELECT
  j.id,
  1,
  'V1',
  jsonb_build_object(
    'id', j.id,
    'jobName', j.job_name,
    'jobGroup', j.job_group,
    'jobType', j.job_type,
    'runtimeMode', j.runtime_mode,
    'submitType', j.submit_type,
    'executionMode', j.execution_mode,
    'clusterId', j.cluster_id,
    'currentExecutionId', j.current_execution_id,
    'flinkJobId', j.flink_job_id,
    'status', j.status,
    'publishStatus', j.publish_status,
    'content', j.content,
    'mainClass', j.main_class,
    'args', j.args,
    'flinkConfig', j.flink_config,
    'parallelism', j.parallelism,
    'savepointPath', j.savepoint_path,
    'applicationImage', j.application_image,
    'jarUri', j.jar_uri,
    'dependencyRefs', j.dependency_refs,
    'description', j.description,
    'jobTags', j.job_tags,
    'docUrl', j.doc_url,
    'alertChannelId', j.alert_channel_id,
    'alertRule', j.alert_rule,
    'createdAt', j.created_at,
    'updatedAt', j.updated_at
  )::text,
  '初始化测试发布版本 V1',
  j.tenant_id,
  (
    SELECT u.id
    FROM rf_user u
    WHERE u.username = 'superadmin@rayflow.cn'
      AND u.deleted = 0
    LIMIT 1
  )
FROM rf_flink_job j
WHERE j.tenant_id = :default_tenant_id
  AND j.job_name IN (
    'flink-sql-datagen-demo',
    'flink-sql-select-preview-demo',
    'paimon-batch-word-count-demo',
    'ods-user-log-sync',
    'dwd-click-event-cleanup',
    'dws-user-behavior-hourly'
  );

-- ==============================================================================
-- 调度编排 Demo: scheduler-demo 三节点批处理工作流
-- ==============================================================================
DO $$
DECLARE
  v_tenant_id BIGINT;
  v_user_id BIGINT;
  v_workflow_id BIGINT;
  v_ods_job_id BIGINT;
  v_dwd_job_id BIGINT;
  v_dws_job_id BIGINT;
  v_channel_id BIGINT;
BEGIN
  SELECT id INTO v_tenant_id
  FROM rf_tenant
  WHERE tenant_slug = 'default'
    AND deleted = 0
  LIMIT 1;

  SELECT id INTO v_user_id
  FROM rf_user
  WHERE username = 'superadmin@rayflow.cn'
    AND deleted = 0
  LIMIT 1;

  SELECT id INTO v_channel_id
  FROM rf_notification_channel
  WHERE name = '站内通知'
    AND tenant_id = v_tenant_id
    AND deleted = 0
  LIMIT 1;

  IF v_channel_id IS NULL THEN
    INSERT INTO rf_notification_channel (
      name,
      type,
      config_json,
      enabled,
      tenant_id
    )
    VALUES (
      '站内通知',
      'inapp',
      '{}',
      1,
      v_tenant_id
    )
    RETURNING id INTO v_channel_id;
  END IF;

  SELECT id INTO v_ods_job_id
  FROM rf_flink_job
  WHERE tenant_id = v_tenant_id
    AND job_group = 'demo/batch/scheduler'
    AND job_name = 'ods-user-log-sync'
    AND deleted = 0
  LIMIT 1;

  SELECT id INTO v_dwd_job_id
  FROM rf_flink_job
  WHERE tenant_id = v_tenant_id
    AND job_group = 'demo/batch/scheduler'
    AND job_name = 'dwd-click-event-cleanup'
    AND deleted = 0
  LIMIT 1;

  SELECT id INTO v_dws_job_id
  FROM rf_flink_job
  WHERE tenant_id = v_tenant_id
    AND job_group = 'demo/batch/scheduler'
    AND job_name = 'dws-user-behavior-hourly'
    AND deleted = 0
  LIMIT 1;

  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION '默认组织不存在，无法初始化 scheduler-demo 工作流';
  END IF;

  IF v_ods_job_id IS NULL OR v_dwd_job_id IS NULL OR v_dws_job_id IS NULL THEN
    RAISE EXCEPTION 'demo/batch/scheduler 三个 Flink 作业不完整，无法初始化调度工作流';
  END IF;

  SELECT id INTO v_workflow_id
  FROM rf_scheduler_workflow
  WHERE tenant_id = v_tenant_id
    AND workflow_name = 'scheduler-demo-user-behavior-pipeline'
  LIMIT 1;

  IF v_workflow_id IS NOT NULL THEN
    DELETE FROM rf_scheduler_execution_log WHERE workflow_id = v_workflow_id;
    DELETE FROM rf_scheduler_node_execution WHERE workflow_id = v_workflow_id;
    DELETE FROM rf_scheduler_execution WHERE workflow_id = v_workflow_id;
    DELETE FROM rf_scheduler_workflow_version WHERE workflow_id = v_workflow_id;
    DELETE FROM rf_scheduler_workflow_variable WHERE workflow_id = v_workflow_id;
    DELETE FROM rf_scheduler_workflow_edge WHERE workflow_id = v_workflow_id;
    DELETE FROM rf_scheduler_workflow_node WHERE workflow_id = v_workflow_id;
    DELETE FROM rf_scheduler_workflow WHERE id = v_workflow_id;
  END IF;

  INSERT INTO rf_scheduler_workflow (
    workflow_name,
    description,
    cron,
    period,
    timezone,
    status,
    execution_mode,
    failure_strategy,
    concurrent_policy,
    alert_channel_id,
    tenant_id,
    created_by
  )
  VALUES (
    'scheduler-demo-user-behavior-pipeline',
    '测试环境调度编排 Demo：按 ODS -> DWD -> DWS 顺序编排 demo/batch/scheduler 下的三个 Flink 批作业，整体约 36 秒，方便验证异步运行和取消。',
    NULL,
    '手动触发 / 每日批处理',
    current_setting('rayflow.timezone', true),
    'PAUSED',
    'TOPOLOGY',
    'BLOCK_ALL',
    'SERIAL_RUNS',
    v_channel_id,
    v_tenant_id,
    v_user_id
  )
  RETURNING id INTO v_workflow_id;

  INSERT INTO rf_scheduler_workflow_node (
    workflow_id,
    node_key,
    flink_job_id,
    job_name,
    job_type,
    max_retries,
    retry_interval,
    timeout_minutes,
    on_timeout,
    position_x,
    position_y,
    tenant_id
  )
  VALUES
    (v_workflow_id, 'ods_user_log_sync', v_ods_job_id, 'ods-user-log-sync', 'SQL', 1, 60, 30, 'ALARM_ONLY', 80, 120, v_tenant_id),
    (v_workflow_id, 'dwd_click_event_cleanup', v_dwd_job_id, 'dwd-click-event-cleanup', 'SQL', 1, 60, 30, 'ALARM_ONLY', 380, 120, v_tenant_id),
    (v_workflow_id, 'dws_user_behavior_hourly', v_dws_job_id, 'dws-user-behavior-hourly', 'SQL', 1, 60, 30, 'ALARM_ONLY', 680, 120, v_tenant_id);

  INSERT INTO rf_scheduler_workflow_edge (
    workflow_id,
    from_node_key,
    to_node_key,
    strategy,
    tenant_id
  )
  VALUES
    (v_workflow_id, 'ods_user_log_sync', 'dwd_click_event_cleanup', 'WAIT_SUCCESS', v_tenant_id),
    (v_workflow_id, 'dwd_click_event_cleanup', 'dws_user_behavior_hourly', 'WAIT_SUCCESS', v_tenant_id);

  INSERT INTO rf_scheduler_workflow_variable (
    workflow_id,
    variable_key,
    variable_value,
    tenant_id
  )
  VALUES
    (v_workflow_id, 'biz_date', '${yyyy-MM-dd}', v_tenant_id);

  INSERT INTO rf_scheduler_workflow_version (
    workflow_id,
    version_no,
    version_name,
    snapshot_json,
    remark,
    tenant_id,
    created_by
  )
  VALUES (
    v_workflow_id,
    1,
    'V1',
    jsonb_build_object(
      'workflow', jsonb_build_object(
        'id', v_workflow_id,
        'workflowName', 'scheduler-demo-user-behavior-pipeline',
        'description', '测试环境调度编排 Demo：按 ODS -> DWD -> DWS 顺序编排 demo/batch/scheduler 下的三个 Flink 批作业，整体约 36 秒，方便验证异步运行和取消。',
        'cron', NULL,
        'period', '手动触发 / 每日批处理',
        'timezone', current_setting('rayflow.timezone', true),
        'status', 'PAUSED',
        'executionMode', 'TOPOLOGY',
        'failureStrategy', 'BLOCK_ALL',
        'concurrentPolicy', 'SERIAL_RUNS',
        'alertChannelId', v_channel_id,
        'nodeCount', 3,
        'latestVersion', 'V1',
        'latestExecutionStatus', NULL
      ),
      'nodes', jsonb_build_array(
        jsonb_build_object(
          'nodeKey', 'ods_user_log_sync',
          'flinkJobId', v_ods_job_id,
          'jobName', 'ods-user-log-sync',
          'jobType', 'SQL',
          'maxRetries', 1,
          'retryInterval', 60,
          'timeoutMinutes', 30,
          'onTimeout', 'ALARM_ONLY',
          'positionX', 80,
          'positionY', 120
        ),
        jsonb_build_object(
          'nodeKey', 'dwd_click_event_cleanup',
          'flinkJobId', v_dwd_job_id,
          'jobName', 'dwd-click-event-cleanup',
          'jobType', 'SQL',
          'maxRetries', 1,
          'retryInterval', 60,
          'timeoutMinutes', 30,
          'onTimeout', 'ALARM_ONLY',
          'positionX', 380,
          'positionY', 120
        ),
        jsonb_build_object(
          'nodeKey', 'dws_user_behavior_hourly',
          'flinkJobId', v_dws_job_id,
          'jobName', 'dws-user-behavior-hourly',
          'jobType', 'SQL',
          'maxRetries', 1,
          'retryInterval', 60,
          'timeoutMinutes', 30,
          'onTimeout', 'ALARM_ONLY',
          'positionX', 680,
          'positionY', 120
        )
      ),
      'edges', jsonb_build_array(
        jsonb_build_object(
          'fromNodeKey', 'ods_user_log_sync',
          'toNodeKey', 'dwd_click_event_cleanup',
          'strategy', 'WAIT_SUCCESS'
        ),
        jsonb_build_object(
          'fromNodeKey', 'dwd_click_event_cleanup',
          'toNodeKey', 'dws_user_behavior_hourly',
          'strategy', 'WAIT_SUCCESS'
        )
      ),
      'variables', jsonb_build_array(
        jsonb_build_object(
          'variableKey', 'biz_date',
          'variableValue', '${yyyy-MM-dd}'
        )
      )
    )::text,
    '初始化 scheduler-demo 三节点批处理编排版本',
    v_tenant_id,
    v_user_id
  );
END $$;

-- ------------------------------------------------------------------------------
-- 默认告警渠道
-- ------------------------------------------------------------------------------
UPDATE rf_notification_channel
SET
  type = 'inapp',
  config_json = '{}',
  enabled = 1,
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE name = '站内通知'
  AND tenant_id = :default_tenant_id;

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
  :default_tenant_id
WHERE NOT EXISTS (
  SELECT 1
  FROM rf_notification_channel
  WHERE name = '站内通知'
    AND tenant_id = :default_tenant_id
);
