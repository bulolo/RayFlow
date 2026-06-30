-- ==============================================================================
-- RayFlow 测试数据初始化脚本
-- ==============================================================================

INSERT INTO rf_tenant (tenant_name, tenant_slug, status, description)
SELECT '默认组织', 'default', 'ACTIVE', '系统初始化默认组织'
WHERE NOT EXISTS (
  SELECT 1
  FROM rf_tenant
  WHERE tenant_slug = 'default'
);

-- Paimon 测试 Catalog
UPDATE rf_paimon_catalog
SET
  warehouse = 's3://lakedata/paimon',
  metastore_type = 'filesystem',
  options = '{
    "type":"paimon",
    "s3.endpoint":"http://192.168.103.113:9010",
    "s3.access-key":"yTaSTipLTvJY86qkJGEO",
    "s3.secret-key":"SisnaqWR0uMxa52PjeZGq5HilQA1a3PRXDz4R8v4",
    "fs.s3a.connection.timeout":"600",
    "s3.path.style.access":"true",
    "fs.s3a.connection.maximum":"800"
  }',
  status = 'ACTIVE',
  description = '测试 Paimon Catalog',
  tenant_id = (SELECT id FROM rf_tenant WHERE tenant_slug = 'default'),
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE catalog_name = 'paimon'
  AND tenant_id = (SELECT id FROM rf_tenant WHERE tenant_slug = 'default');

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
    "type":"paimon",
    "s3.endpoint":"http://192.168.103.113:9010",
    "s3.access-key":"yTaSTipLTvJY86qkJGEO",
    "s3.secret-key":"SisnaqWR0uMxa52PjeZGq5HilQA1a3PRXDz4R8v4",
    "fs.s3a.connection.timeout":"600",
    "s3.path.style.access":"true",
    "fs.s3a.connection.maximum":"800"
  }',
  'ACTIVE',
  '测试 Paimon Catalog',
  t.id
FROM rf_tenant t
WHERE t.tenant_slug = 'default'
  AND NOT EXISTS (
    SELECT 1
    FROM rf_paimon_catalog c
    WHERE c.catalog_name = 'paimon'
      AND c.tenant_id = t.id
  );

-- Flink 测试集群
UPDATE rf_flink_cluster
SET
  cluster_type = 'standalone',
  address = 'http://flink-jobmanager:8081',
  gateway_address = 'http://flink-sql-gateway:8083',
  status = 'RUNNING',
  flink_version = '2.3.0',
  description = '测试 Flink Cluster',
  tenant_id = (SELECT id FROM rf_tenant WHERE tenant_slug = 'default'),
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE cluster_name = 'flink-dev'
  AND tenant_id = (SELECT id FROM rf_tenant WHERE tenant_slug = 'default');

INSERT INTO rf_flink_cluster (
  cluster_name,
  cluster_type,
  address,
  gateway_address,
  status,
  flink_version,
  description,
  tenant_id
)
SELECT
  'flink-dev',
  'standalone',
  'http://flink-jobmanager:8081',
  'http://flink-sql-gateway:8083',
  'RUNNING',
  '2.3.0',
  '测试 Flink Cluster',
  t.id
FROM rf_tenant t
WHERE t.tenant_slug = 'default'
  AND NOT EXISTS (
    SELECT 1
    FROM rf_flink_cluster c
    WHERE c.cluster_name = 'flink-dev'
      AND c.tenant_id = t.id
  );

-- Flink SQL Demo: datagen source 写入 blackhole sink
UPDATE rf_flink_job
SET
  cluster_id = (SELECT id FROM rf_flink_cluster WHERE cluster_name = 'flink-dev' AND tenant_id = rf_flink_job.tenant_id LIMIT 1),
  job_type = 'SQL',
  job_group = 'demo',
  execution_mode = 'standalone',
  status = 'CREATED',
  content = $$
CREATE TEMPORARY TABLE demo_source (
  id BIGINT,
  name STRING
) WITH (
  'connector' = 'datagen',
  'rows-per-second' = '1',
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
  flink_config = '{}',
  parallelism = 1,
  savepoint_path = NULL,
  description = '最小 Flink SQL 测试任务：datagen source 写入 blackhole sink',
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE job_name = 'flink-sql-datagen-demo'
  AND tenant_id = (SELECT id FROM rf_tenant WHERE tenant_slug = 'default');

INSERT INTO rf_flink_job (
  job_name,
  job_group,
  job_type,
  execution_mode,
  cluster_id,
  status,
  content,
  args,
  flink_config,
  parallelism,
  description,
  tenant_id
)
SELECT
  'flink-sql-datagen-demo',
  'demo',
  'SQL',
  'standalone',
  c.id,
  'CREATED',
  $$
CREATE TEMPORARY TABLE demo_source (
  id BIGINT,
  name STRING
) WITH (
  'connector' = 'datagen',
  'rows-per-second' = '1',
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
  '{}',
  1,
  '最小 Flink SQL 测试任务：datagen source 写入 blackhole sink',
  t.id
FROM rf_tenant t
JOIN rf_flink_cluster c ON c.cluster_name = 'flink-dev' AND c.tenant_id = t.id
WHERE t.tenant_slug = 'default'
  AND NOT EXISTS (
    SELECT 1
    FROM rf_flink_job j
    WHERE j.job_name = 'flink-sql-datagen-demo'
      AND j.tenant_id = t.id
  );

-- Flink SQL Demo: SELECT 查询预览
UPDATE rf_flink_job
SET
  cluster_id = (SELECT id FROM rf_flink_cluster WHERE cluster_name = 'flink-dev' AND tenant_id = rf_flink_job.tenant_id LIMIT 1),
  job_type = 'SQL',
  job_group = 'demo',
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
  flink_config = '{}',
  parallelism = 1,
  savepoint_path = NULL,
  description = 'Flink SQL 查询 Demo：datagen 数据源实时 select 结果展示',
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE job_name = 'flink-sql-select-preview-demo'
  AND tenant_id = (SELECT id FROM rf_tenant WHERE tenant_slug = 'default');

INSERT INTO rf_flink_job (
  job_name,
  job_group,
  job_type,
  execution_mode,
  cluster_id,
  submit_type,
  status,
  content,
  args,
  flink_config,
  parallelism,
  description,
  tenant_id
)
SELECT
  'flink-sql-select-preview-demo',
  'demo',
  'SQL',
  'standalone',
  c.id,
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
  '{}',
  1,
  'Flink SQL 查询 Demo：datagen 数据源实时 select 结果展示',
  t.id
FROM rf_tenant t
JOIN rf_flink_cluster c ON c.cluster_name = 'flink-dev' AND c.tenant_id = t.id
WHERE t.tenant_slug = 'default'
  AND NOT EXISTS (
    SELECT 1
    FROM rf_flink_job j
    WHERE j.job_name = 'flink-sql-select-preview-demo'
      AND j.tenant_id = t.id
  );

-- ==============================================================================
-- 编排调试真实作业 1: ods-user-log-sync (ODS层 日志批采集入湖)
-- ==============================================================================
UPDATE rf_flink_job
SET
  cluster_id = (SELECT id FROM rf_flink_cluster WHERE cluster_name = 'flink-dev' AND tenant_id = rf_flink_job.tenant_id LIMIT 1),
  job_type = 'SQL',
  job_group = 'scheduler-demo',
  execution_mode = 'standalone',
  status = 'CREATED',
  content = $$
SET 'execution.runtime-mode' = 'BATCH';

-- ods-user-log-sync: 批采集用户访问日志数据并同步至 ODS
CREATE TEMPORARY TABLE user_activity_source (
  user_id STRING,
  behavior STRING,
  item_id BIGINT,
  category_id INT,
  timestamp_ms BIGINT
) WITH (
  'connector' = 'datagen',
  'number-of-rows' = '100',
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
  flink_config = '{}',
  parallelism = 1,
  savepoint_path = NULL,
  description = '批任务 - 编排链源头：ods-user-log-sync - 批采集日志并同步 ODS',
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE job_name = 'ods-user-log-sync'
  AND tenant_id = (SELECT id FROM rf_tenant WHERE tenant_slug = 'default');

INSERT INTO rf_flink_job (
  job_name,
  job_group,
  job_type,
  execution_mode,
  cluster_id,
  status,
  content,
  args,
  flink_config,
  parallelism,
  description,
  tenant_id
)
SELECT
  'ods-user-log-sync',
  'scheduler-demo',
  'SQL',
  'standalone',
  c.id,
  'CREATED',
  $$
SET 'execution.runtime-mode' = 'BATCH';

-- ods-user-log-sync: 批采集用户访问日志数据并同步至 ODS
CREATE TEMPORARY TABLE user_activity_source (
  user_id STRING,
  behavior STRING,
  item_id BIGINT,
  category_id INT,
  timestamp_ms BIGINT
) WITH (
  'connector' = 'datagen',
  'number-of-rows' = '100',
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
  '{}',
  1,
  '批任务 - 编排链源头：ods-user-log-sync - 批采集日志并同步 ODS',
  t.id
FROM rf_tenant t
JOIN rf_flink_cluster c ON c.cluster_name = 'flink-dev' AND c.tenant_id = t.id
WHERE t.tenant_slug = 'default'
  AND NOT EXISTS (
    SELECT 1
    FROM rf_flink_job j
    WHERE j.job_name = 'ods-user-log-sync'
      AND j.tenant_id = t.id
  );

-- ==============================================================================
-- 编排调试真实作业 2: dwd-click-event-cleanup (DWD层 日志批清洗明细)
-- ==============================================================================
UPDATE rf_flink_job
SET
  cluster_id = (SELECT id FROM rf_flink_cluster WHERE cluster_name = 'flink-dev' AND tenant_id = rf_flink_job.tenant_id LIMIT 1),
  job_type = 'SQL',
  job_group = 'scheduler-demo',
  execution_mode = 'standalone',
  status = 'CREATED',
  content = $$
SET 'execution.runtime-mode' = 'BATCH';

-- dwd-click-event-cleanup: 批清洗 ODS 原始日志，剔除空用户与非点击事件
CREATE TEMPORARY TABLE ods_user_log_source (
  user_id STRING,
  behavior STRING,
  item_id BIGINT,
  category_id INT,
  event_time TIMESTAMP(3)
) WITH (
  'connector' = 'datagen',
  'number-of-rows' = '100'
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
  flink_config = '{}',
  parallelism = 1,
  savepoint_path = NULL,
  description = '批任务 - 编排链中游：dwd-click-event-cleanup - 批清洗 ODS 日志明细',
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE job_name = 'dwd-click-event-cleanup'
  AND tenant_id = (SELECT id FROM rf_tenant WHERE tenant_slug = 'default');

INSERT INTO rf_flink_job (
  job_name,
  job_group,
  job_type,
  execution_mode,
  cluster_id,
  status,
  content,
  args,
  flink_config,
  parallelism,
  description,
  tenant_id
)
SELECT
  'dwd-click-event-cleanup',
  'scheduler-demo',
  'SQL',
  'standalone',
  c.id,
  'CREATED',
  $$
SET 'execution.runtime-mode' = 'BATCH';

-- dwd-click-event-cleanup: 批清洗 ODS 原始日志，剔除空用户与非点击事件
CREATE TEMPORARY TABLE ods_user_log_source (
  user_id STRING,
  behavior STRING,
  item_id BIGINT,
  category_id INT,
  event_time TIMESTAMP(3)
) WITH (
  'connector' = 'datagen',
  'number-of-rows' = '100'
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
  '{}',
  1,
  '批任务 - 编排链中游：dwd-click-event-cleanup - 批清洗 ODS 日志明细',
  t.id
FROM rf_tenant t
JOIN rf_flink_cluster c ON c.cluster_name = 'flink-dev' AND c.tenant_id = t.id
WHERE t.tenant_slug = 'default'
  AND NOT EXISTS (
    SELECT 1
    FROM rf_flink_job j
    WHERE j.job_name = 'dwd-click-event-cleanup'
      AND j.tenant_id = t.id
  );

-- ==============================================================================
-- 编排调试真实作业 3: dws-user-behavior-hourly (DWS层 日志批聚合指标)
-- ==============================================================================
UPDATE rf_flink_job
SET
  cluster_id = (SELECT id FROM rf_flink_cluster WHERE cluster_name = 'flink-dev' AND tenant_id = rf_flink_job.tenant_id LIMIT 1),
  job_type = 'SQL',
  job_group = 'scheduler-demo',
  execution_mode = 'standalone',
  status = 'CREATED',
  content = $$
SET 'execution.runtime-mode' = 'BATCH';

-- dws-user-behavior-hourly: 批聚合用户的点击频率，构建 DWS 聚合层
CREATE TEMPORARY TABLE dwd_click_event_source (
  user_id STRING,
  item_id BIGINT,
  category_id INT,
  action_time TIMESTAMP(3)
) WITH (
  'connector' = 'datagen',
  'number-of-rows' = '100'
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
  flink_config = '{}',
  parallelism = 1,
  savepoint_path = NULL,
  description = '批任务 - 编排链终端：dws-user-behavior-hourly - 批聚合用户点击指标',
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE job_name = 'dws-user-behavior-hourly'
  AND tenant_id = (SELECT id FROM rf_tenant WHERE tenant_slug = 'default');

INSERT INTO rf_flink_job (
  job_name,
  job_group,
  job_type,
  execution_mode,
  cluster_id,
  status,
  content,
  args,
  flink_config,
  parallelism,
  description,
  tenant_id
)
SELECT
  'dws-user-behavior-hourly',
  'scheduler-demo',
  'SQL',
  'standalone',
  c.id,
  'CREATED',
  $$
SET 'execution.runtime-mode' = 'BATCH';

-- dws-user-behavior-hourly: 批聚合用户的点击频率，构建 DWS 聚合层
CREATE TEMPORARY TABLE dwd_click_event_source (
  user_id STRING,
  item_id BIGINT,
  category_id INT,
  action_time TIMESTAMP(3)
) WITH (
  'connector' = 'datagen',
  'number-of-rows' = '100'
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
  '{}',
  1,
  '批任务 - 编排链终端：dws-user-behavior-hourly - 批聚合用户点击指标',
  t.id
FROM rf_tenant t
JOIN rf_flink_cluster c ON c.cluster_name = 'flink-dev' AND c.tenant_id = t.id
WHERE t.tenant_slug = 'default'
  AND NOT EXISTS (
    SELECT 1
    FROM rf_flink_job j
    WHERE j.job_name = 'dws-user-behavior-hourly'
      AND j.tenant_id = t.id
  );


