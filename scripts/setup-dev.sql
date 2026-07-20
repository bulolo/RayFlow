-- ==============================================================================
-- RayFlow 本地开发数据配置脚本
-- 约束:
--   1. 仅允许初始化本地开发数据
--   2. 禁止在本文件中维护表结构, 所有 DDL 必须通过 Flyway migration 维护
-- ==============================================================================

\set ON_ERROR_STOP on

-- ------------------------------------------------------------------------------
-- 系统默认工作空间校验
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

  IF array_length(v_missing, 1) IS NOT NULL THEN
    RAISE EXCEPTION '系统预置资源缺失: %。请先启动或重启后端完成系统初始化', array_to_string(v_missing, ', ');
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 开发工作空间
-- ------------------------------------------------------------------------------

UPDATE rf_tenant
SET
  tenant_name = '开发',
  status = 'ACTIVE',
  description = 'make setup-dev 初始化的本地开发工作空间',
  default_parallelism = 1,
  savepoint_retention = 5,
  job_version_retention = 5,
  job_execution_retention = 10,
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE tenant_slug = 'dev';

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
SELECT
  '开发',
  'dev',
  'ACTIVE',
  'make setup-dev 初始化的本地开发工作空间',
  1,
  5,
  5,
  10
WHERE NOT EXISTS (
  SELECT 1
  FROM rf_tenant
  WHERE tenant_slug = 'dev'
);

SELECT id AS dev_tenant_id
FROM rf_tenant
WHERE tenant_slug = 'dev'
  AND deleted = 0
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

INSERT INTO rf_tenant_user (
  tenant_id,
  user_id,
  tenant_role
)
SELECT
  t.id,
  u.id,
  'ADMIN'
FROM rf_user u
JOIN rf_tenant t
  ON (
    u.username = 'admin@rayflow.cn'
    AND t.tenant_slug = 'dev'
  ) OR (
    u.username IN ('chen_yigao', 'huang_jiabin', 'huang_chuanyun', 'zheng_jiasheng', 'chen_peixin')
    AND t.tenant_slug IN ('default', 'dev')
  )
WHERE t.deleted = 0
  AND u.deleted = 0
ON CONFLICT (tenant_id, user_id) DO UPDATE
SET
  tenant_role = 'ADMIN',
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0;

UPDATE rf_notification_channel
SET
  type = 'inapp',
  config_json = '{}',
  enabled = 1,
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE tenant_id = :dev_tenant_id
  AND name = '站内通知';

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
);

UPDATE rf_notification_channel
SET
  type = 'wecom',
  config_json = '{"webhook_url":"https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=58043c4d-2c16-41db-a80b-dccb8bb829c5"}',
  enabled = 1,
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE tenant_id = :dev_tenant_id
  AND name = '企业微信测试';

INSERT INTO rf_notification_channel (
  name,
  type,
  config_json,
  enabled,
  tenant_id
)
SELECT
  '企业微信测试',
  'wecom',
  '{"webhook_url":"https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=58043c4d-2c16-41db-a80b-dccb8bb829c5"}',
  1,
  :dev_tenant_id
WHERE NOT EXISTS (
  SELECT 1
  FROM rf_notification_channel
  WHERE tenant_id = :dev_tenant_id
    AND name = '企业微信测试'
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
-- 外部 Paimon 测试环境
-- 与系统内置 rayflow-paimon Catalog 分离，供开发环境连接独立 S3 服务。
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
    "s3.endpoint": "http://192.168.103.113:9010",
    "s3.access-key": "yTaSTipLTvJY86qkJGEO",
    "s3.secret-key": "SisnaqWR0uMxa52PjeZGq5HilQA1a3PRXDz4R8v4",
    "s3.path.style.access": "true",
    "s3.region": "us-east-1",
    "fs.s3a.connection.timeout": "600",
    "fs.s3a.connection.maximum": "800"
  }',
  'ACTIVE',
  '外部 Paimon 测试 Catalog（192.168.103.113:9010）',
  :dev_tenant_id
)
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
VALUES (
  'paimon-catalog',
  $paimon_catalog$
CREATE CATALOG paimon WITH (
  'type' = 'paimon',
  'warehouse' = 's3://lakedata/rayflow-paimon',
  's3.endpoint' = 'http://192.168.103.113:9010',
  's3.access-key' = 'yTaSTipLTvJY86qkJGEO',
  's3.secret-key' = 'SisnaqWR0uMxa52PjeZGq5HilQA1a3PRXDz4R8v4',
  's3.path.style.access' = 'true',
  's3.region' = 'us-east-1',
  'fs.s3a.connection.timeout' = '600',
  'fs.s3a.connection.maximum' = '800'
);

USE CATALOG paimon;
$paimon_catalog$,
  '外部 Paimon 测试 Catalog 变量：连接 192.168.103.113:9010。',
  :dev_tenant_id
)
ON CONFLICT (tenant_id, variable_name) WHERE deleted = 0 DO UPDATE
SET
  variable_value = EXCLUDED.variable_value,
  description = EXCLUDED.description,
  updated_at = CURRENT_TIMESTAMP;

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
  'paimon-backup',
  's3://lakedata/paimon',
  'filesystem',
  '{
    "type": "paimon",
    "s3.endpoint": "http://192.168.103.113:9010",
    "s3.access-key": "yTaSTipLTvJY86qkJGEO",
    "s3.secret-key": "SisnaqWR0uMxa52PjeZGq5HilQA1a3PRXDz4R8v4",
    "s3.path.style.access": "true",
    "s3.region": "us-east-1",
    "fs.s3a.connection.timeout": "600",
    "fs.s3a.connection.maximum": "800"
  }',
  'ACTIVE',
  '旧版 paimon catalog',
  :dev_tenant_id
)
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
VALUES (
  'paimon-backup-catalog',
  $paimon_backup_catalog$
CREATE CATALOG paimon WITH (
  'type' = 'paimon',
  'warehouse' = 's3://lakedata/paimon',
  's3.endpoint' = 'http://192.168.103.113:9010',
  's3.access-key' = 'yTaSTipLTvJY86qkJGEO',
  's3.secret-key' = 'SisnaqWR0uMxa52PjeZGq5HilQA1a3PRXDz4R8v4',
  's3.path.style.access' = 'true',
  's3.region' = 'us-east-1',
  'fs.s3a.connection.timeout' = '600',
  'fs.s3a.connection.maximum' = '800'
);

USE CATALOG paimon;
$paimon_backup_catalog$,
  '旧版 paimon catalog',
  :dev_tenant_id
)
ON CONFLICT (tenant_id, variable_name) WHERE deleted = 0 DO UPDATE
SET
  variable_value = EXCLUDED.variable_value,
  description = EXCLUDED.description,
  updated_at = CURRENT_TIMESTAMP;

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
WHERE tenant_id = :dev_tenant_id;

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
  :dev_tenant_id
WHERE NOT EXISTS (
  SELECT 1
  FROM rf_model_provider_config
  WHERE tenant_id = :dev_tenant_id
);

-- ------------------------------------------------------------------------------
-- 镜像仓库
-- ------------------------------------------------------------------------------

UPDATE rf_image_registry_config
SET
  registry_url = 'http://192.168.103.162:8088',
  namespace_name = 'rayflow-dev',
  username = 'share',
  password = 'Share2026',
  enabled = 1,
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE tenant_id = :dev_tenant_id;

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
  'rayflow-dev',
  'share',
  'Share2026',
  1,
  :dev_tenant_id
WHERE NOT EXISTS (
  SELECT 1
  FROM rf_image_registry_config
  WHERE tenant_id = :dev_tenant_id
);

-- ------------------------------------------------------------------------------
-- StarRocks 连接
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
  '192.168.103.201',
  9030,
  'root',
  '@dakewe2022',
  'scm',
  'UNTESTED',
  '测试 StarRocks 连接',
  :dev_tenant_id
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
-- Debezium 连接器服务
-- ------------------------------------------------------------------------------
INSERT INTO rf_debezium_connector (
  connector_name,
  connect_url,
  status,
  description,
  tenant_id
)
VALUES (
  'debezium-connect-dev',
  'http://192.168.103.151:18083',
  'UNTESTED',
  '开发环境 Debezium / Kafka Connect 服务',
  :dev_tenant_id
)
ON CONFLICT (tenant_id, connector_name) WHERE deleted = 0 DO UPDATE
SET connect_url = EXCLUDED.connect_url,
    status = EXCLUDED.status,
    description = EXCLUDED.description,
    updated_at = CURRENT_TIMESTAMP;
-- ------------------------------------------------------------------------------
-- Debezium CDC 作业模板（从 lake-web TEST 环境迁移）
-- ------------------------------------------------------------------------------
INSERT INTO rf_debezium_cdc_job (
  job_name,
  connector_class,
  config,
  status,
  description,
  tenant_id
)
VALUES
  ('source-sqlserver-wms-receipt-cdc-schemas', 'io.debezium.connector.sqlserver.SqlServerConnector', '{"connector.class":"io.debezium.connector.sqlserver.SqlServerConnector","database.encrypt":false,"database.hostname":"192.168.103.155","database.names":"SCPRD_REPL","database.password":"dakewesa1999$","database.port":"1433","database.user":"sa","decimal.handling.mode":"string","errors.log.enable":true,"errors.log.include.messages":true,"event.processing.failure.handling.mode":"warn","hstore.handling.mode":"json","include.schema.changes":false,"key.converter":"org.apache.kafka.connect.json.JsonConverter","key.converter.schemas.enable":false,"schema.history.internal.kafka.bootstrap.servers":"192.168.103.113:9192,192.168.103.113:9292,192.168.103.113:9392","schema.history.internal.kafka.topic":"schemahistory.wms-receipt-cdc","schema.history.internal.store.only.captured.databases.ddl":true,"schema.history.internal.store.only.captured.tables.ddl":true,"schema.include.list":"wmwhse[0-9]+","table.include.list":"wmwhse[0-9]+.RECEIPT","topic.creation.default.cleanup.policy":"delete","topic.creation.default.partitions":3,"topic.creation.default.replication.factor":1,"topic.creation.default.retention.ms":"259200000","topic.prefix":"ods-wms-receipt","transforms":"Reroute","transforms.Reroute.topic.regex":"(.*)wmwhse[0-9]+.RECEIPT","transforms.Reroute.topic.replacement":"ods_wms_receipt","transforms.Reroute.type":"io.debezium.transforms.ByLogicalTableRouter","value.converter":"org.apache.kafka.connect.json.JsonConverter","value.converter.schemas.enable":true}', 'ACTIVE', '入库单', :dev_tenant_id),
  ('source-sqlserver-wms-receipt-detail-cdc-schemas', 'io.debezium.connector.sqlserver.SqlServerConnector', '{"connector.class":"io.debezium.connector.sqlserver.SqlServerConnector","database.encrypt":false,"database.hostname":"192.168.103.155","database.names":"SCPRD_REPL","database.password":"dakewesa1999$","database.port":"1433","database.user":"sa","decimal.handling.mode":"string","errors.log.enable":true,"errors.log.include.messages":true,"event.processing.failure.handling.mode":"warn","hstore.handling.mode":"json","include.schema.changes":false,"key.converter":"org.apache.kafka.connect.json.JsonConverter","key.converter.schemas.enable":false,"schema.history.internal.kafka.bootstrap.servers":"192.168.103.113:9192,192.168.103.113:9292,192.168.103.113:9392","schema.history.internal.kafka.topic":"schemahistory.wms-receipt-detail-cdc","schema.history.internal.store.only.captured.databases.ddl":true,"schema.history.internal.store.only.captured.tables.ddl":true,"schema.include.list":"wmwhse[0-9]+","table.include.list":"wmwhse[0-9]+.RECEIPTDETAIL","topic.creation.default.cleanup.policy":"delete","topic.creation.default.partitions":3,"topic.creation.default.replication.factor":1,"topic.creation.default.retention.ms":"259200000","topic.prefix":"ods-wms-receipt-detail","transforms":"Reroute","transforms.Reroute.topic.regex":"(.*)wmwhse[0-9]+.RECEIPTDETAIL","transforms.Reroute.topic.replacement":"ods_wms_receipt_detail","transforms.Reroute.type":"io.debezium.transforms.ByLogicalTableRouter","value.converter":"org.apache.kafka.connect.json.JsonConverter","value.converter.schemas.enable":true}', 'ACTIVE', '入库单明细', :dev_tenant_id),
  ('source-sqlserver-wms-order-detail-cdc-schemas', 'io.debezium.connector.sqlserver.SqlServerConnector', '{"connector.class":"io.debezium.connector.sqlserver.SqlServerConnector","database.encrypt":false,"database.hostname":"192.168.103.155","database.names":"SCPRD_REPL","database.password":"dakewesa1999$","database.port":"1433","database.user":"sa","decimal.handling.mode":"string","errors.log.enable":true,"errors.log.include.messages":true,"event.processing.failure.handling.mode":"warn","hstore.handling.mode":"json","include.schema.changes":false,"key.converter":"org.apache.kafka.connect.json.JsonConverter","key.converter.schemas.enable":false,"schema.history.internal.kafka.bootstrap.servers":"192.168.103.113:9192,192.168.103.113:9292,192.168.103.113:9392","schema.history.internal.kafka.topic":"schemahistory.wms-order-detail-cdc","schema.history.internal.store.only.captured.databases.ddl":true,"schema.history.internal.store.only.captured.tables.ddl":true,"schema.include.list":"wmwhse[0-9]+","table.include.list":"wmwhse[0-9]+.ORDERDETAIL","topic.creation.default.cleanup.policy":"delete","topic.creation.default.partitions":3,"topic.creation.default.replication.factor":1,"topic.creation.default.retention.ms":"259200000","topic.prefix":"ods-wms-order-detail","transforms":"Reroute","transforms.Reroute.topic.regex":"(.*)wmwhse[0-9]+.ORDERDETAIL","transforms.Reroute.topic.replacement":"ods_wms_order_detail","transforms.Reroute.type":"io.debezium.transforms.ByLogicalTableRouter","value.converter":"org.apache.kafka.connect.json.JsonConverter","value.converter.schemas.enable":true}', 'ACTIVE', '出库单明细', :dev_tenant_id),
  ('source-sqlserver-wms-orders-cdc-schemas', 'io.debezium.connector.sqlserver.SqlServerConnector', '{"connector.class":"io.debezium.connector.sqlserver.SqlServerConnector","database.encrypt":false,"database.hostname":"192.168.103.155","database.names":"SCPRD_REPL","database.password":"dakewesa1999$","database.port":"1433","database.user":"sa","decimal.handling.mode":"string","errors.log.enable":true,"errors.log.include.messages":true,"event.processing.failure.handling.mode":"warn","hstore.handling.mode":"json","include.schema.changes":false,"key.converter":"org.apache.kafka.connect.json.JsonConverter","key.converter.schemas.enable":false,"schema.history.internal.kafka.bootstrap.servers":"192.168.103.113:9192,192.168.103.113:9292,192.168.103.113:9392","schema.history.internal.kafka.topic":"schemahistory.wms-orders-cdc","schema.history.internal.store.only.captured.databases.ddl":true,"schema.history.internal.store.only.captured.tables.ddl":true,"schema.include.list":"wmwhse[0-9]+","table.include.list":"wmwhse[0-9]+.ORDERS","topic.creation.default.cleanup.policy":"delete","topic.creation.default.partitions":3,"topic.creation.default.replication.factor":1,"topic.creation.default.retention.ms":"259200000","topic.prefix":"ods-wms-orders","transforms":"Reroute","transforms.Reroute.topic.regex":"(.*)wmwhse[0-9]+.ORDERS","transforms.Reroute.topic.replacement":"ods_wms_orders","transforms.Reroute.type":"io.debezium.transforms.ByLogicalTableRouter","value.converter":"org.apache.kafka.connect.json.JsonConverter","value.converter.schemas.enable":true}', 'ACTIVE', '出库单', :dev_tenant_id),
  ('source-sqlserver-wms-pick-detail-cdc-schemas', 'io.debezium.connector.sqlserver.SqlServerConnector', '{"connector.class":"io.debezium.connector.sqlserver.SqlServerConnector","database.encrypt":false,"database.hostname":"192.168.103.155","database.names":"SCPRD_REPL","database.password":"dakewesa1999$","database.port":"1433","database.user":"sa","decimal.handling.mode":"string","errors.log.enable":true,"errors.log.include.messages":true,"event.processing.failure.handling.mode":"warn","hstore.handling.mode":"json","include.schema.changes":false,"key.converter":"org.apache.kafka.connect.json.JsonConverter","key.converter.schemas.enable":false,"schema.history.internal.kafka.bootstrap.servers":"192.168.103.113:9192,192.168.103.113:9292,192.168.103.113:9392","schema.history.internal.kafka.topic":"schemahistory.wms-picker-detail-cdc","schema.history.internal.store.only.captured.databases.ddl":true,"schema.history.internal.store.only.captured.tables.ddl":true,"schema.include.list":"wmwhse[0-9]+","table.include.list":"wmwhse[0-9]+.PICKDETAIL","topic.creation.default.cleanup.policy":"delete","topic.creation.default.partitions":3,"topic.creation.default.replication.factor":1,"topic.creation.default.retention.ms":"259200000","topic.prefix":"ods-wms-picker-detail","transforms":"Reroute","transforms.Reroute.topic.regex":"(.*)wmwhse[0-9]+.PICKDETAIL","transforms.Reroute.topic.replacement":"ods_wms_picker_detail","transforms.Reroute.type":"io.debezium.transforms.ByLogicalTableRouter","value.converter":"org.apache.kafka.connect.json.JsonConverter","value.converter.schemas.enable":true}', 'ACTIVE', '拣货明细', :dev_tenant_id),
  ('source-sqlserver-wms-rtx-transfer-cdc-schemas', 'io.debezium.connector.sqlserver.SqlServerConnector', '{"connector.class":"io.debezium.connector.sqlserver.SqlServerConnector","database.encrypt":false,"database.hostname":"192.168.103.155","database.names":"SCPRD_REPL","database.password":"dakewesa1999$","database.port":"1433","database.user":"sa","decimal.handling.mode":"string","errors.log.enable":true,"errors.log.include.messages":true,"event.processing.failure.handling.mode":"warn","hstore.handling.mode":"json","include.schema.changes":false,"key.converter":"org.apache.kafka.connect.json.JsonConverter","key.converter.schemas.enable":false,"schema.history.internal.kafka.bootstrap.servers":"192.168.103.113:9192,192.168.103.113:9292,192.168.103.113:9392","schema.history.internal.kafka.topic":"schemahistory.wms-rtx-transfer-cdc","schema.history.internal.store.only.captured.databases.ddl":true,"schema.history.internal.store.only.captured.tables.ddl":true,"schema.include.list":"wmwhse[0-9]+","table.include.list":"wmwhse[0-9]+.rtx_transfer","topic.creation.default.cleanup.policy":"delete","topic.creation.default.partitions":3,"topic.creation.default.replication.factor":1,"topic.creation.default.retention.ms":"259200000","topic.prefix":"ods-wms-rtx-transfer","transforms":"Reroute","transforms.Reroute.topic.regex":"(.*)wmwhse[0-9]+.rtx_transfer","transforms.Reroute.topic.replacement":"ods_wms_rtx_transfer","transforms.Reroute.type":"io.debezium.transforms.ByLogicalTableRouter","value.converter":"org.apache.kafka.connect.json.JsonConverter","value.converter.schemas.enable":true}', 'ACTIVE', '待转移单', :dev_tenant_id),
  ('source-sqlserver-wms-rtx-transfer-detail-cdc-schemas', 'io.debezium.connector.sqlserver.SqlServerConnector', '{"connector.class":"io.debezium.connector.sqlserver.SqlServerConnector","database.encrypt":false,"database.hostname":"192.168.103.155","database.names":"SCPRD_REPL","database.password":"dakewesa1999$","database.port":"1433","database.user":"sa","decimal.handling.mode":"string","errors.log.enable":true,"errors.log.include.messages":true,"event.processing.failure.handling.mode":"warn","hstore.handling.mode":"json","include.schema.changes":false,"key.converter":"org.apache.kafka.connect.json.JsonConverter","key.converter.schemas.enable":false,"schema.history.internal.kafka.bootstrap.servers":"192.168.103.113:9192,192.168.103.113:9292,192.168.103.113:9392","schema.history.internal.kafka.topic":"schemahistory.wms-rtx-transfer-detail-cdc","schema.history.internal.store.only.captured.databases.ddl":true,"schema.history.internal.store.only.captured.tables.ddl":true,"schema.include.list":"wmwhse[0-9]+","table.include.list":"wmwhse[0-9]+.RTX_TRANSFERDETAIL","topic.creation.default.cleanup.policy":"delete","topic.creation.default.partitions":3,"topic.creation.default.replication.factor":1,"topic.creation.default.retention.ms":"259200000","topic.prefix":"ods-wms-rtx-transfer-detail","transforms":"Reroute","transforms.Reroute.topic.regex":"(.*)wmwhse[0-9]+.RTX_TRANSFERDETAIL","transforms.Reroute.topic.replacement":"ods_wms_rtx_transfer_detail","transforms.Reroute.type":"io.debezium.transforms.ByLogicalTableRouter","value.converter":"org.apache.kafka.connect.json.JsonConverter","value.converter.schemas.enable":true}', 'ACTIVE', '待转移单明细分配库存', :dev_tenant_id),
  ('source-sqlserver-wms-rtx-transferde-cdc-schemas', 'io.debezium.connector.sqlserver.SqlServerConnector', '{"connector.class":"io.debezium.connector.sqlserver.SqlServerConnector","database.encrypt":false,"database.hostname":"192.168.103.155","database.names":"SCPRD_REPL","database.password":"dakewesa1999$","database.port":"1433","database.user":"sa","decimal.handling.mode":"string","errors.log.enable":true,"errors.log.include.messages":true,"event.processing.failure.handling.mode":"warn","hstore.handling.mode":"json","include.schema.changes":false,"key.converter":"org.apache.kafka.connect.json.JsonConverter","key.converter.schemas.enable":false,"schema.history.internal.kafka.bootstrap.servers":"192.168.103.113:9192,192.168.103.113:9292,192.168.103.113:9392","schema.history.internal.kafka.topic":"schemahistory.wms-rtx-transferde-cdc","schema.history.internal.store.only.captured.databases.ddl":true,"schema.history.internal.store.only.captured.tables.ddl":true,"schema.include.list":"wmwhse[0-9]+","table.include.list":"wmwhse[0-9]+.rtx_transferde","topic.creation.default.cleanup.policy":"delete","topic.creation.default.partitions":3,"topic.creation.default.replication.factor":1,"topic.creation.default.retention.ms":"259200000","topic.prefix":"ods-wms-rtx-transferde","transforms":"Reroute","transforms.Reroute.topic.regex":"(.*)wmwhse[0-9]+.rtx_transferde","transforms.Reroute.topic.replacement":"ods_wms_rtx_transferde","transforms.Reroute.type":"io.debezium.transforms.ByLogicalTableRouter","value.converter":"org.apache.kafka.connect.json.JsonConverter","value.converter.schemas.enable":true}', 'ACTIVE', '待转移单明细', :dev_tenant_id),
  ('source-sqlserver-wms-transfer-cdc-schemas', 'io.debezium.connector.sqlserver.SqlServerConnector', '{"connector.class":"io.debezium.connector.sqlserver.SqlServerConnector","database.encrypt":false,"database.hostname":"192.168.103.155","database.names":"SCPRD_REPL","database.password":"dakewesa1999$","database.port":"1433","database.user":"sa","decimal.handling.mode":"string","errors.log.enable":true,"errors.log.include.messages":true,"event.processing.failure.handling.mode":"warn","hstore.handling.mode":"json","include.schema.changes":false,"key.converter":"org.apache.kafka.connect.json.JsonConverter","key.converter.schemas.enable":false,"schema.history.internal.kafka.bootstrap.servers":"192.168.103.113:9192,192.168.103.113:9292,192.168.103.113:9392","schema.history.internal.kafka.topic":"schemahistory.wms-transfer-cdc","schema.history.internal.store.only.captured.databases.ddl":true,"schema.history.internal.store.only.captured.tables.ddl":true,"schema.include.list":"wmwhse[0-9]+","table.include.list":"wmwhse[0-9]+.TRANSFER","topic.creation.default.cleanup.policy":"delete","topic.creation.default.partitions":3,"topic.creation.default.replication.factor":1,"topic.creation.default.retention.ms":"259200000","topic.prefix":"ods-wms-transfer","transforms":"Reroute","transforms.Reroute.topic.regex":"(.*)wmwhse[0-9]+.TRANSFER","transforms.Reroute.topic.replacement":"ods_wms_transfer","transforms.Reroute.type":"io.debezium.transforms.ByLogicalTableRouter","value.converter":"org.apache.kafka.connect.json.JsonConverter","value.converter.schemas.enable":true}', 'ACTIVE', '内部转移单', :dev_tenant_id),
  ('source-sqlserver-wms-transfer-detail-cdc-schemas', 'io.debezium.connector.sqlserver.SqlServerConnector', '{"connector.class":"io.debezium.connector.sqlserver.SqlServerConnector","database.encrypt":false,"database.hostname":"192.168.103.155","database.names":"SCPRD_REPL","database.password":"dakewesa1999$","database.port":"1433","database.user":"sa","decimal.handling.mode":"string","errors.log.enable":true,"errors.log.include.messages":true,"event.processing.failure.handling.mode":"warn","hstore.handling.mode":"json","include.schema.changes":false,"key.converter":"org.apache.kafka.connect.json.JsonConverter","key.converter.schemas.enable":false,"schema.history.internal.kafka.bootstrap.servers":"192.168.103.113:9192,192.168.103.113:9292,192.168.103.113:9392","schema.history.internal.kafka.topic":"schemahistory.wms-transfer-detail-cdc","schema.history.internal.store.only.captured.databases.ddl":true,"schema.history.internal.store.only.captured.tables.ddl":true,"schema.include.list":"wmwhse[0-9]+","table.include.list":"wmwhse[0-9]+.TRANSFERDETAIL","topic.creation.default.cleanup.policy":"delete","topic.creation.default.partitions":3,"topic.creation.default.replication.factor":1,"topic.creation.default.retention.ms":"259200000","topic.prefix":"ods-wms-transfer-detail","transforms":"Reroute","transforms.Reroute.topic.regex":"(.*)wmwhse[0-9]+.TRANSFERDETAIL","transforms.Reroute.topic.replacement":"ods_wms_transfer_detail","transforms.Reroute.type":"io.debezium.transforms.ByLogicalTableRouter","value.converter":"org.apache.kafka.connect.json.JsonConverter","value.converter.schemas.enable":true}', 'ACTIVE', '内部转移单明细', :dev_tenant_id),
  ('source-sqlserver-wms-lotattribute-cdc-schemas', 'io.debezium.connector.sqlserver.SqlServerConnector', '{"connector.class":"io.debezium.connector.sqlserver.SqlServerConnector","database.encrypt":false,"database.hostname":"192.168.103.155","database.names":"SCPRD_REPL","database.password":"dakewesa1999$","database.port":"1433","database.user":"sa","decimal.handling.mode":"string","errors.log.enable":true,"errors.log.include.messages":true,"event.processing.failure.handling.mode":"warn","hstore.handling.mode":"json","include.schema.changes":false,"key.converter":"org.apache.kafka.connect.json.JsonConverter","key.converter.schemas.enable":false,"schema.history.internal.kafka.bootstrap.servers":"192.168.103.113:9192,192.168.103.113:9292,192.168.103.113:9392","schema.history.internal.kafka.topic":"schemahistory.wms-lotattribute-cdc","schema.history.internal.store.only.captured.databases.ddl":true,"schema.history.internal.store.only.captured.tables.ddl":true,"schema.include.list":"wmwhse[0-9]+","table.include.list":"wmwhse[0-9]+.LOTATTRIBUTE","topic.creation.default.cleanup.policy":"delete","topic.creation.default.partitions":3,"topic.creation.default.replication.factor":1,"topic.creation.default.retention.ms":"259200000","topic.prefix":"ods-wms-lotattribute","transforms":"Reroute","transforms.Reroute.topic.regex":"(.*)wmwhse[0-9]+.LOTATTRIBUTE","transforms.Reroute.topic.replacement":"ods_wms_lotattribute","transforms.Reroute.type":"io.debezium.transforms.ByLogicalTableRouter","value.converter":"org.apache.kafka.connect.json.JsonConverter","value.converter.schemas.enable":true}', 'ACTIVE', '批属性', :dev_tenant_id),
  ('source-sqlserver-wms-lotxlocxid-cdc-schemas', 'io.debezium.connector.sqlserver.SqlServerConnector', '{"connector.class":"io.debezium.connector.sqlserver.SqlServerConnector","database.encrypt":false,"database.hostname":"192.168.103.155","database.names":"SCPRD_REPL","database.password":"dakewesa1999$","database.port":"1433","database.user":"sa","decimal.handling.mode":"string","errors.log.enable":true,"errors.log.include.messages":true,"event.processing.failure.handling.mode":"warn","hstore.handling.mode":"json","include.schema.changes":false,"key.converter":"org.apache.kafka.connect.json.JsonConverter","key.converter.schemas.enable":false,"schema.history.internal.kafka.bootstrap.servers":"192.168.103.113:9192,192.168.103.113:9292,192.168.103.113:9392","schema.history.internal.kafka.topic":"schemahistory.wms-lotxlocxid-cdc","schema.history.internal.store.only.captured.databases.ddl":true,"schema.history.internal.store.only.captured.tables.ddl":true,"schema.include.list":"wmwhse[0-9]+","table.include.list":"wmwhse[0-9]+.LOTXLOCXID","topic.creation.default.cleanup.policy":"delete","topic.creation.default.partitions":3,"topic.creation.default.replication.factor":1,"topic.creation.default.retention.ms":"259200000","topic.prefix":"ods-wms-lotxlocxid","transforms":"Reroute","transforms.Reroute.topic.regex":"(.*)wmwhse[0-9]+.LOTXLOCXID","transforms.Reroute.topic.replacement":"ods_wms_lotxlocxid","transforms.Reroute.type":"io.debezium.transforms.ByLogicalTableRouter","value.converter":"org.apache.kafka.connect.json.JsonConverter","value.converter.schemas.enable":true}', 'ACTIVE', '库存', :dev_tenant_id),
  ('source-sqlserver-wms-rtx-palletreg-cdc-schemas', 'io.debezium.connector.sqlserver.SqlServerConnector', '{"connector.class":"io.debezium.connector.sqlserver.SqlServerConnector","database.encrypt":false,"database.hostname":"192.168.103.155","database.names":"SCPRD_REPL","database.password":"dakewesa1999$","database.port":"1433","database.user":"sa","decimal.handling.mode":"string","errors.log.enable":true,"errors.log.include.messages":true,"event.processing.failure.handling.mode":"warn","hstore.handling.mode":"json","include.schema.changes":false,"key.converter":"org.apache.kafka.connect.json.JsonConverter","key.converter.schemas.enable":false,"schema.history.internal.kafka.bootstrap.servers":"192.168.103.113:9192,192.168.103.113:9292,192.168.103.113:9392","schema.history.internal.kafka.topic":"schemahistory.wms-rtx-palletreg-cdc","schema.history.internal.store.only.captured.databases.ddl":true,"schema.history.internal.store.only.captured.tables.ddl":true,"schema.include.list":"wmwhse[0-9]+","table.include.list":"wmwhse[0-9]+.RTX_PALLETREG","topic.creation.default.cleanup.policy":"delete","topic.creation.default.partitions":3,"topic.creation.default.replication.factor":1,"topic.creation.default.retention.ms":"259200000","topic.prefix":"ods-wms-rtx-palletreg","transforms":"Reroute","transforms.Reroute.topic.regex":"(.*)wmwhse[0-9]+.RTX_PALLETREG","transforms.Reroute.topic.replacement":"ods_wms_rtx_palletreg","transforms.Reroute.type":"io.debezium.transforms.ByLogicalTableRouter","value.converter":"org.apache.kafka.connect.json.JsonConverter","value.converter.schemas.enable":true}', 'ACTIVE', '坐标盒绑定明细', :dev_tenant_id),
  ('source-sqlserver-wms-rtx-pipelinestock-cdc-schemas', 'io.debezium.connector.sqlserver.SqlServerConnector', '{"connector.class":"io.debezium.connector.sqlserver.SqlServerConnector","database.encrypt":false,"database.hostname":"192.168.103.155","database.names":"SCPRD_REPL","database.password":"dakewesa1999$","database.port":"1433","database.user":"sa","decimal.handling.mode":"string","errors.log.enable":true,"errors.log.include.messages":true,"event.processing.failure.handling.mode":"warn","hstore.handling.mode":"json","include.schema.changes":false,"key.converter":"org.apache.kafka.connect.json.JsonConverter","key.converter.schemas.enable":false,"schema.history.internal.kafka.bootstrap.servers":"192.168.103.113:9192,192.168.103.113:9292,192.168.103.113:9392","schema.history.internal.kafka.topic":"schemahistory.wms-rtx-pipelinestock-cdc","schema.history.internal.store.only.captured.databases.ddl":true,"schema.history.internal.store.only.captured.tables.ddl":true,"schema.include.list":"wmwhse[0-9]+","table.include.list":"wmwhse[0-9]+.RTX_PIPELINESTOCK","topic.creation.default.cleanup.policy":"delete","topic.creation.default.partitions":3,"topic.creation.default.replication.factor":1,"topic.creation.default.retention.ms":"259200000","topic.prefix":"ods-wms-rtx-pipelinestock","transforms":"Reroute","transforms.Reroute.topic.regex":"(.*)wmwhse[0-9]+.RTX_PIPELINESTOCK","transforms.Reroute.topic.replacement":"ods_wms_rtx_pipelinestock","transforms.Reroute.type":"io.debezium.transforms.ByLogicalTableRouter","value.converter":"org.apache.kafka.connect.json.JsonConverter","value.converter.schemas.enable":true}', 'ACTIVE', '在途库存', :dev_tenant_id),
  ('source-sqlserver-wms-skustocksurplus-month-cdc-schemas', 'io.debezium.connector.sqlserver.SqlServerConnector', '{"connector.class":"io.debezium.connector.sqlserver.SqlServerConnector","database.encrypt":false,"database.hostname":"192.168.103.155","database.names":"SCPRD_REPL","database.password":"dakewesa1999$","database.port":"1433","database.user":"sa","decimal.handling.mode":"string","errors.log.enable":true,"errors.log.include.messages":true,"event.processing.failure.handling.mode":"warn","hstore.handling.mode":"json","include.schema.changes":false,"key.converter":"org.apache.kafka.connect.json.JsonConverter","key.converter.schemas.enable":false,"schema.history.internal.kafka.bootstrap.servers":"192.168.103.113:9192,192.168.103.113:9292,192.168.103.113:9392","schema.history.internal.kafka.topic":"schemahistory.wms-skustocksurplus-month-cdc","schema.history.internal.store.only.captured.databases.ddl":true,"schema.history.internal.store.only.captured.tables.ddl":true,"schema.include.list":"wmwhse[0-9]+","table.include.list":"wmwhse[0-9]+.SKUSTOCKSURPLUS_MONTH","topic.creation.default.cleanup.policy":"delete","topic.creation.default.partitions":2,"topic.creation.default.replication.factor":1,"topic.creation.default.retention.ms":"259200000","topic.prefix":"ods-wms-skustocksurplus-month","transforms":"Reroute","transforms.Reroute.topic.regex":"(.*)wmwhse[0-9]+.SKUSTOCKSURPLUS_MONTH","transforms.Reroute.topic.replacement":"ods_wms_skustocksurplus_month","transforms.Reroute.type":"io.debezium.transforms.ByLogicalTableRouter","value.converter":"org.apache.kafka.connect.json.JsonConverter","value.converter.schemas.enable":true}', 'ACTIVE', '库存结余备份-月', :dev_tenant_id),
  ('source-sqlserver-wms-rtx-ship-cdc-schemas', 'io.debezium.connector.sqlserver.SqlServerConnector', '{"connector.class":"io.debezium.connector.sqlserver.SqlServerConnector","database.encrypt":false,"database.hostname":"192.168.103.155","database.names":"SCPRD_REPL","database.password":"dakewesa1999$","database.port":"1433","database.user":"sa","decimal.handling.mode":"string","errors.log.enable":true,"errors.log.include.messages":true,"event.processing.failure.handling.mode":"warn","hstore.handling.mode":"json","include.schema.changes":false,"key.converter":"org.apache.kafka.connect.json.JsonConverter","key.converter.schemas.enable":false,"schema.history.internal.kafka.bootstrap.servers":"192.168.103.113:9192,192.168.103.113:9292,192.168.103.113:9392","schema.history.internal.kafka.topic":"schemahistory.wms-rtx-ship-cdc","schema.history.internal.store.only.captured.databases.ddl":true,"schema.history.internal.store.only.captured.tables.ddl":true,"schema.include.list":"wmwhse[0-9]+","table.include.list":"wmwhse[0-9]+.RTX_SHIP","topic.creation.default.cleanup.policy":"delete","topic.creation.default.partitions":3,"topic.creation.default.replication.factor":1,"topic.creation.default.retention.ms":"259200000","topic.prefix":"ods-wms-rtx-ship-v1","transforms":"Reroute","transforms.Reroute.topic.regex":"(.*)wmwhse[0-9]+.RTX_SHIP","transforms.Reroute.topic.replacement":"ods_wms_rtx_ship","transforms.Reroute.type":"io.debezium.transforms.ByLogicalTableRouter","value.converter":"org.apache.kafka.connect.json.JsonConverter","value.converter.schemas.enable":true}', 'ACTIVE', '集货发运', :dev_tenant_id),
  ('source-sqlserver-wms-rtx-shipdetail-cdc-schemas', 'io.debezium.connector.sqlserver.SqlServerConnector', '{"connector.class":"io.debezium.connector.sqlserver.SqlServerConnector","database.encrypt":false,"database.hostname":"192.168.103.155","database.names":"SCPRD_REPL","database.password":"dakewesa1999$","database.port":"1433","database.user":"sa","decimal.handling.mode":"string","errors.log.enable":true,"errors.log.include.messages":true,"event.processing.failure.handling.mode":"warn","hstore.handling.mode":"json","include.schema.changes":false,"key.converter":"org.apache.kafka.connect.json.JsonConverter","key.converter.schemas.enable":false,"schema.history.internal.kafka.bootstrap.servers":"192.168.103.113:9192,192.168.103.113:9292,192.168.103.113:9392","schema.history.internal.kafka.topic":"schemahistory.wms-rtx-shipdetail-cdc","schema.history.internal.store.only.captured.databases.ddl":true,"schema.history.internal.store.only.captured.tables.ddl":true,"schema.include.list":"wmwhse[0-9]+","table.include.list":"wmwhse[0-9]+.RTX_SHIPDETAIL","topic.creation.default.cleanup.policy":"delete","topic.creation.default.partitions":3,"topic.creation.default.replication.factor":1,"topic.creation.default.retention.ms":"259200000","topic.prefix":"ods-wms-rtx-shipdetail-v1","transforms":"Reroute","transforms.Reroute.topic.regex":"(.*)wmwhse[0-9]+.RTX_SHIPDETAIL","transforms.Reroute.topic.replacement":"ods_wms_rtx_shipdetail","transforms.Reroute.type":"io.debezium.transforms.ByLogicalTableRouter","value.converter":"org.apache.kafka.connect.json.JsonConverter","value.converter.schemas.enable":true}', 'ACTIVE', '集货发运明细', :dev_tenant_id),
  ('source-sqlserver-wms-rtx-lockindex-cdc-schemas', 'io.debezium.connector.sqlserver.SqlServerConnector', '{"connector.class":"io.debezium.connector.sqlserver.SqlServerConnector","database.encrypt":false,"database.hostname":"192.168.103.155","database.names":"SCPRD_REPL","database.password":"dakewesa1999$","database.port":"1433","database.user":"sa","decimal.handling.mode":"string","errors.log.enable":true,"errors.log.include.messages":true,"event.processing.failure.handling.mode":"warn","hstore.handling.mode":"json","include.schema.changes":false,"key.converter":"org.apache.kafka.connect.json.JsonConverter","key.converter.schemas.enable":false,"schema.history.internal.kafka.bootstrap.servers":"192.168.103.113:9192,192.168.103.113:9292,192.168.103.113:9392","schema.history.internal.kafka.topic":"schemahistory.wms-rtx-lockindex-cdc","schema.history.internal.store.only.captured.databases.ddl":true,"schema.history.internal.store.only.captured.tables.ddl":true,"schema.include.list":"wmwhse[0-9]+","table.include.list":"wmwhse[0-9]+.RTX_LOCKINDEX","topic.creation.default.cleanup.policy":"delete","topic.creation.default.partitions":3,"topic.creation.default.replication.factor":1,"topic.creation.default.retention.ms":"259200000","topic.prefix":"ods-wms-rtx-lockindex","transforms":"Reroute","transforms.Reroute.topic.regex":"(.*)wmwhse[0-9]+.RTX_LOCKINDEX","transforms.Reroute.topic.replacement":"ods_wms_rtx_lockindex","transforms.Reroute.type":"io.debezium.transforms.ByLogicalTableRouter","value.converter":"org.apache.kafka.connect.json.JsonConverter","value.converter.schemas.enable":true}', 'ACTIVE', '锁库指令索引', :dev_tenant_id),
  ('source-sqlserver-wms-rtx-locklist-cdc-schemas', 'io.debezium.connector.sqlserver.SqlServerConnector', '{"connector.class":"io.debezium.connector.sqlserver.SqlServerConnector","database.encrypt":false,"database.hostname":"192.168.103.155","database.names":"SCPRD_REPL","database.password":"dakewesa1999$","database.port":"1433","database.user":"sa","decimal.handling.mode":"string","errors.log.enable":true,"errors.log.include.messages":true,"event.processing.failure.handling.mode":"warn","hstore.handling.mode":"json","include.schema.changes":false,"key.converter":"org.apache.kafka.connect.json.JsonConverter","key.converter.schemas.enable":false,"schema.history.internal.kafka.bootstrap.servers":"192.168.103.113:9192,192.168.103.113:9292,192.168.103.113:9392","schema.history.internal.kafka.topic":"schemahistory.wms-rtx-locklist-cdc","schema.history.internal.store.only.captured.databases.ddl":true,"schema.history.internal.store.only.captured.tables.ddl":true,"schema.include.list":"wmwhse[0-9]+","table.include.list":"wmwhse[0-9]+.RTX_LOCKLIST","topic.creation.default.cleanup.policy":"delete","topic.creation.default.partitions":3,"topic.creation.default.replication.factor":1,"topic.creation.default.retention.ms":"259200000","topic.prefix":"ods-wms-rtx-locklist","transforms":"Reroute","transforms.Reroute.topic.regex":"(.*)wmwhse[0-9]+.RTX_LOCKLIST","transforms.Reroute.topic.replacement":"ods_wms_rtx_locklist","transforms.Reroute.type":"io.debezium.transforms.ByLogicalTableRouter","value.converter":"org.apache.kafka.connect.json.JsonConverter","value.converter.schemas.enable":true}', 'ACTIVE', '锁库指令', :dev_tenant_id),
  ('source-sqlserver-wms-rtx-locklist-detail-cdc-schemas', 'io.debezium.connector.sqlserver.SqlServerConnector', '{"connector.class":"io.debezium.connector.sqlserver.SqlServerConnector","database.encrypt":false,"database.hostname":"192.168.103.155","database.names":"SCPRD_REPL","database.password":"dakewesa1999$","database.port":"1433","database.user":"sa","decimal.handling.mode":"string","errors.log.enable":true,"errors.log.include.messages":true,"event.processing.failure.handling.mode":"warn","hstore.handling.mode":"json","include.schema.changes":false,"key.converter":"org.apache.kafka.connect.json.JsonConverter","key.converter.schemas.enable":false,"schema.history.internal.kafka.bootstrap.servers":"192.168.103.113:9192,192.168.103.113:9292,192.168.103.113:9392","schema.history.internal.kafka.topic":"schemahistory.wms-rtx-locklist-detail-cdc","schema.history.internal.store.only.captured.databases.ddl":true,"schema.history.internal.store.only.captured.tables.ddl":true,"schema.include.list":"wmwhse[0-9]+","table.include.list":"wmwhse[0-9]+.RTX_LOCKLISTDETAIL","topic.creation.default.cleanup.policy":"delete","topic.creation.default.partitions":3,"topic.creation.default.replication.factor":1,"topic.creation.default.retention.ms":"259200000","topic.prefix":"ods-wms-rtx-locklist-detail","transforms":"Reroute","transforms.Reroute.topic.regex":"(.*)wmwhse[0-9]+.RTX_LOCKLISTDETAIL","transforms.Reroute.topic.replacement":"ods_wms_rtx_locklist_detail","transforms.Reroute.type":"io.debezium.transforms.ByLogicalTableRouter","value.converter":"org.apache.kafka.connect.json.JsonConverter","value.converter.schemas.enable":true}', 'ACTIVE', '锁库指令明细', :dev_tenant_id),
  ('source-sqlserver-wms-sku-cdc-schemas', 'io.debezium.connector.sqlserver.SqlServerConnector', '{"connector.class":"io.debezium.connector.sqlserver.SqlServerConnector","database.encrypt":false,"database.hostname":"192.168.103.155","database.names":"SCPRD_REPL","database.password":"dakewesa1999$","database.port":"1433","database.user":"sa","decimal.handling.mode":"string","errors.log.enable":true,"errors.log.include.messages":true,"event.processing.failure.handling.mode":"warn","hstore.handling.mode":"json","include.schema.changes":false,"key.converter":"org.apache.kafka.connect.json.JsonConverter","key.converter.schemas.enable":false,"schema.history.internal.kafka.bootstrap.servers":"192.168.103.113:9192,192.168.103.113:9292,192.168.103.113:9392","schema.history.internal.kafka.topic":"schemahistory.wms-sku-cdc","schema.history.internal.store.only.captured.databases.ddl":true,"schema.history.internal.store.only.captured.tables.ddl":true,"schema.include.list":"wmwhse1","table.include.list":"wmwhse1.SKU","topic.creation.default.cleanup.policy":"delete","topic.creation.default.partitions":3,"topic.creation.default.replication.factor":1,"topic.creation.default.retention.ms":"259200000","topic.prefix":"ods-wms-sku","transforms":"Reroute","transforms.Reroute.topic.regex":"(.*)wmwhse[0-9]+.SKU","transforms.Reroute.topic.replacement":"ods_wms_sku","transforms.Reroute.type":"io.debezium.transforms.ByLogicalTableRouter","value.converter":"org.apache.kafka.connect.json.JsonConverter","value.converter.schemas.enable":true}', 'ACTIVE', '物料', :dev_tenant_id)
ON CONFLICT (tenant_id, job_name) WHERE deleted = 0 DO UPDATE
SET connector_class = EXCLUDED.connector_class,
    config = EXCLUDED.config,
    status = EXCLUDED.status,
    description = EXCLUDED.description,
    updated_at = CURRENT_TIMESTAMP;

SELECT id AS platform_cluster_id
FROM rf_flink_cluster
WHERE cluster_scope = 'PLATFORM'
  AND deleted = 0
ORDER BY id
LIMIT 1
\gset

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
  address = 'http://192.168.103.232:8081',
  gateway_address = 'http://192.168.103.232:8083',
  status = 'UNTESTED',
  flink_version = :'flink_version',
  jar_baseline = 'RUNTIME_MANAGED',
  description = '开发 Flink Runtime',
  gateway_status = 'UNREACHABLE',
  cluster_scope = 'TENANT',
  tenant_id = :dev_tenant_id,
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE cluster_name = 'standalone'
  AND tenant_id = :dev_tenant_id;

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
  'http://192.168.103.232:8081',
  'http://192.168.103.232:8083',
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
  );

SELECT id AS flink_dev_cluster_id
FROM rf_flink_cluster
WHERE cluster_name = 'standalone'
  AND tenant_id = :dev_tenant_id
LIMIT 1
\gset

UPDATE rf_flink_cluster
SET
  cluster_type = 'kubernetes',
  deployment_mode = 'application',
  address = NULL,
  gateway_address = NULL,
  status = 'UNTESTED',
  flink_version = :'flink_version',
  namespace_name = 'flink-dev',
  service_account = 'flink-dev',
  image = :'k8s_image',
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
    env: "dev"
    flink: "true"
    dwd: "true"
  tolerations:
    - key: "env"
      operator: "Equal"
      value: "dev-flink"
      effect: "NoSchedule"
  containers:
    - name: flink-main-container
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
  default_job_manager_memory = '1024Mi',
  default_job_manager_cpu = 1,
  default_task_manager_memory = '1024Mi',
  default_task_manager_cpu = 1,
  default_task_slots = 1,
  checkpoint_dir = 'file:///tmp/points/checkpoints',
  savepoint_dir = 'file:///tmp/points/savepoints',
  jar_baseline = 'UNKNOWN',
  description = '开发 Kubernetes Application Flink Runtime，Checkpoint/Savepoint 使用 flink-points-pvc，Kube Config 留空时使用容器 /root/.kube/config',
  gateway_status = 'NOT_CONFIGURED',
  cluster_scope = 'TENANT',
  tenant_id = :dev_tenant_id,
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE cluster_name = 'k8s'
  AND tenant_id = :dev_tenant_id;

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
  'flink-dev',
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
  tolerations:
    - key: "env"
      operator: "Equal"
      value: "dev-flink"
      effect: "NoSchedule"
  containers:
    - name: flink-main-container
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
  '1024Mi',
  1,
  '1024Mi',
  1,
  1,
  'file:///tmp/points/checkpoints',
  'file:///tmp/points/savepoints',
  '开发 Kubernetes Application Flink Runtime，Checkpoint/Savepoint 使用 flink-points-pvc，Kube Config 留空时使用容器 /root/.kube/config',
  'NOT_CONFIGURED',
  'TENANT',
  :dev_tenant_id
WHERE NOT EXISTS (
    SELECT 1
    FROM rf_flink_cluster c
    WHERE c.cluster_name = 'k8s'
      AND c.tenant_id = :dev_tenant_id
  );

-- CDC 节点池与 k8s 运行时保持一致，仅使用 env=dev 的 toleration。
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
  pod_template = REPLACE(source.pod_template, 'value: "dev-flink"', 'value: "dev"'),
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
  AND target.tenant_id = :dev_tenant_id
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
  REPLACE(source.pod_template, 'value: "dev-flink"', 'value: "dev"'),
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
  );

SELECT id AS flink_k8s_application_cluster_id
FROM rf_flink_cluster
WHERE cluster_name = 'k8s'
  AND tenant_id = :dev_tenant_id
LIMIT 1
\gset

SELECT id AS flink_k8s_cdc_cluster_id
FROM rf_flink_cluster
WHERE cluster_name = 'k8s-cdc'
  AND tenant_id = :dev_tenant_id
LIMIT 1
\gset

-- ------------------------------------------------------------------------------
-- 学习示例
-- ------------------------------------------------------------------------------

-- 系统启动会预置 Paimon ODS/DWD/DWS 学习示例和学习调度工作流。
-- 本地开发脚本不再维护示例作业，避免系统学习数据和本地调试数据混在一起。
