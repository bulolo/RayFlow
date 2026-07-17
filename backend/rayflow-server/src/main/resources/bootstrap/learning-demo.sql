DO $$
DECLARE
  v_tenant_id BIGINT;
  v_user_id BIGINT;
  v_cluster_id BIGINT;
  v_channel_id BIGINT;
  v_workflow_id BIGINT;
  v_version_id BIGINT;
  v_ods_job_id BIGINT;
  v_dwd_job_id BIGINT;
  v_dws_job_id BIGINT;
  v_paimon_warehouse TEXT;
  v_word_count_jar_uri TEXT;
  v_word_count_output_uri TEXT;
  v_quickstart_sql TEXT;
  v_overwrite_sql TEXT;
  v_remove_orphan_sql TEXT;
  v_ods_sql TEXT;
  v_dwd_sql TEXT;
  v_dws_sql TEXT;
  v_timezone TEXT;
BEGIN
  SELECT id INTO v_tenant_id
  FROM rf_tenant
  WHERE tenant_slug = 'default'
    AND deleted = 0
  LIMIT 1;

  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION '默认工作空间不存在，无法初始化学习示例';
  END IF;

  SELECT id INTO v_user_id
  FROM rf_user
  WHERE username = 'admin@rayflow.cn'
    AND deleted = 0
  LIMIT 1;

  SELECT id INTO v_cluster_id
  FROM rf_flink_cluster
  WHERE cluster_scope = 'PLATFORM'
    AND deleted = 0
  ORDER BY id
  LIMIT 1;

  IF v_cluster_id IS NULL THEN
    RAISE EXCEPTION '平台运行时不存在，无法初始化学习示例';
  END IF;

  SELECT id INTO v_channel_id
  FROM rf_notification_channel
  WHERE tenant_id = v_tenant_id
    AND name = '站内通知'
    AND type = 'inapp'
    AND deleted = 0
  LIMIT 1;

  IF v_channel_id IS NULL THEN
    RAISE EXCEPTION '站内通知渠道不存在，无法初始化学习示例';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM rf_variable
    WHERE tenant_id = v_tenant_id
      AND variable_name = 'rayflow-paimon-catalog'
      AND deleted = 0
  ) THEN
    RAISE EXCEPTION '${rayflow-paimon-catalog} 变量不存在，无法初始化 Paimon 学习示例';
  END IF;

  SELECT warehouse INTO v_paimon_warehouse
  FROM rf_paimon_catalog
  WHERE tenant_id = v_tenant_id
    AND catalog_name = 'rayflow-paimon'
    AND deleted = 0
  LIMIT 1;

  IF v_paimon_warehouse IS NULL THEN
    RAISE EXCEPTION '内置 Paimon Catalog 不存在，无法初始化 Paimon 学习示例';
  END IF;

  SELECT storage_uri INTO v_word_count_jar_uri
  FROM rf_flink_jar_resource
  WHERE resource_scope = 'PLATFORM'
    AND resource_name = 'flink-word-count'
    AND resource_version = '2.2.1'
    AND status = 'ACTIVE'
    AND deleted = 0
  LIMIT 1;

  IF v_word_count_jar_uri IS NULL THEN
    RAISE EXCEPTION 'flink-word-count 示例 JAR 资源不存在，无法初始化 JAR 学习示例';
  END IF;

  v_word_count_output_uri := regexp_replace(
    v_word_count_jar_uri,
    '^s3://([^/]+)/.*$',
    's3://\1/outputs/${tenantSlug}/jobs/${jobName}/${executionId}'
  );

  v_timezone := COALESCE(NULLIF(current_setting('rayflow.timezone', true), ''), 'Asia/Shanghai');

  v_quickstart_sql := $job$
-- Paimon 快速上手：创建一张最小订单表并写入三条数据。
SET 'execution.runtime-mode' = 'batch';

${rayflow-paimon-catalog}

CREATE DATABASE IF NOT EXISTS learning;

CREATE TABLE IF NOT EXISTS learning.quickstart_orders (
  order_id BIGINT,
  user_id BIGINT,
  amount DECIMAL(10, 2),
  order_status STRING,
  dt STRING,
  PRIMARY KEY (order_id) NOT ENFORCED
) WITH (
  'bucket' = '2',
  'file.format' = 'parquet'
);

INSERT INTO learning.quickstart_orders
SELECT *
FROM (
  VALUES
    (1, 1001, CAST(29.90 AS DECIMAL(10, 2)), 'PAID', '2026-07-12'),
    (2, 1002, CAST(58.00 AS DECIMAL(10, 2)), 'PAID', '2026-07-12'),
    (3, 1003, CAST(12.50 AS DECIMAL(10, 2)), 'CANCELED', '2026-07-12')
) AS orders(order_id, user_id, amount, order_status, dt);
$job$;

  v_remove_orphan_sql := $job$
-- Paimon 维护：使用系统 procedure 清理 quickstart_orders 表目录下的孤儿文件。
SET 'execution.runtime-mode' = 'batch';

${rayflow-paimon-catalog}

CREATE DATABASE IF NOT EXISTS learning;

CREATE TABLE IF NOT EXISTS learning.quickstart_orders (
  order_id BIGINT,
  user_id BIGINT,
  amount DECIMAL(10, 2),
  order_status STRING,
  dt STRING,
  PRIMARY KEY (order_id) NOT ENFORCED
) WITH (
  'bucket' = '2',
  'file.format' = 'parquet'
);

CALL sys.remove_orphan_files('learning.quickstart_orders', '2000-01-01 00:00:00', false, 1, 'LOCAL');
$job$;

  v_overwrite_sql := $job$
-- Paimon 覆盖写入：用 INSERT OVERWRITE 重算每日销售汇总。
SET 'execution.runtime-mode' = 'batch';

${rayflow-paimon-catalog}

CREATE DATABASE IF NOT EXISTS learning;

CREATE TABLE IF NOT EXISTS learning.daily_sales_overwrite (
  dt STRING,
  order_count BIGINT,
  sales_amount DECIMAL(18, 2),
  PRIMARY KEY (dt) NOT ENFORCED
) WITH (
  'bucket' = '2',
  'file.format' = 'parquet'
);

INSERT OVERWRITE learning.daily_sales_overwrite
SELECT
  dt,
  COUNT(*) AS order_count,
  SUM(amount) AS sales_amount
FROM (
  VALUES
    ('2026-07-12', CAST(29.90 AS DECIMAL(10, 2))),
    ('2026-07-12', CAST(58.00 AS DECIMAL(10, 2))),
    ('2026-07-13', CAST(66.00 AS DECIMAL(10, 2)))
) AS orders(dt, amount)
GROUP BY dt;
$job$;

  v_ods_sql := $job$
-- ODS：落一批原始订单事件到 Paimon 明细表。
SET 'execution.runtime-mode' = 'batch';

${rayflow-paimon-catalog}

CREATE DATABASE IF NOT EXISTS learning;

CREATE TABLE IF NOT EXISTS learning.ods_order_events (
  order_id BIGINT,
  user_id BIGINT,
  sku_id BIGINT,
  amount DECIMAL(10, 2),
  order_status STRING,
  event_time TIMESTAMP(3),
  dt STRING,
  PRIMARY KEY (order_id) NOT ENFORCED
) WITH (
  'bucket' = '2',
  'file.format' = 'parquet'
);

INSERT INTO learning.ods_order_events
SELECT *
FROM (
  VALUES
    (10001, 101, 9001, CAST(39.90 AS DECIMAL(10, 2)), 'PAID', TIMESTAMP '2026-07-12 09:10:00', '2026-07-12'),
    (10002, 102, 9002, CAST(128.00 AS DECIMAL(10, 2)), 'PAID', TIMESTAMP '2026-07-12 10:20:00', '2026-07-12'),
    (10003, 103, 9001, CAST(18.80 AS DECIMAL(10, 2)), 'CANCELED', TIMESTAMP '2026-07-12 11:30:00', '2026-07-12'),
    (10004, 101, 9003, CAST(66.00 AS DECIMAL(10, 2)), 'PAID', TIMESTAMP '2026-07-13 08:15:00', '2026-07-13')
) AS orders(order_id, user_id, sku_id, amount, order_status, event_time, dt);
$job$;

  v_dwd_sql := $job$
-- DWD：从 ODS 明细中过滤有效支付订单，形成清洗后的事实表。
SET 'execution.runtime-mode' = 'batch';

${rayflow-paimon-catalog}

CREATE DATABASE IF NOT EXISTS learning;

CREATE TABLE IF NOT EXISTS learning.ods_order_events (
  order_id BIGINT,
  user_id BIGINT,
  sku_id BIGINT,
  amount DECIMAL(10, 2),
  order_status STRING,
  event_time TIMESTAMP(3),
  dt STRING,
  PRIMARY KEY (order_id) NOT ENFORCED
) WITH (
  'bucket' = '2',
  'file.format' = 'parquet'
);

CREATE TABLE IF NOT EXISTS learning.dwd_paid_orders (
  order_id BIGINT,
  user_id BIGINT,
  sku_id BIGINT,
  amount DECIMAL(10, 2),
  paid_time TIMESTAMP(3),
  dt STRING,
  PRIMARY KEY (order_id) NOT ENFORCED
) WITH (
  'bucket' = '2',
  'file.format' = 'parquet'
);

INSERT INTO learning.dwd_paid_orders
SELECT
  order_id,
  user_id,
  sku_id,
  amount,
  event_time AS paid_time,
  dt
FROM learning.ods_order_events
WHERE order_status = 'PAID'
  AND amount > CAST(0 AS DECIMAL(10, 2));
$job$;

  v_dws_sql := $job$
-- DWS：按日期汇总有效订单，生成每日销售指标。
SET 'execution.runtime-mode' = 'batch';

${rayflow-paimon-catalog}

CREATE DATABASE IF NOT EXISTS learning;

CREATE TABLE IF NOT EXISTS learning.dwd_paid_orders (
  order_id BIGINT,
  user_id BIGINT,
  sku_id BIGINT,
  amount DECIMAL(10, 2),
  paid_time TIMESTAMP(3),
  dt STRING,
  PRIMARY KEY (order_id) NOT ENFORCED
) WITH (
  'bucket' = '2',
  'file.format' = 'parquet'
);

CREATE TABLE IF NOT EXISTS learning.dws_daily_sales (
  dt STRING,
  order_count BIGINT,
  buyer_count BIGINT,
  sales_amount DECIMAL(18, 2),
  PRIMARY KEY (dt) NOT ENFORCED
) WITH (
  'bucket' = '2',
  'file.format' = 'parquet'
);

INSERT OVERWRITE learning.dws_daily_sales
SELECT
  dt,
  COUNT(*) AS order_count,
  COUNT(DISTINCT user_id) AS buyer_count,
  SUM(amount) AS sales_amount
FROM learning.dwd_paid_orders
GROUP BY dt;
$job$;

  INSERT INTO rf_flink_job (
    job_name, job_group, job_type, runtime_mode, submit_type, execution_mode,
    cluster_id, status, publish_status, content, args, flink_config, parallelism,
    description, job_tags, alert_channel_id, alert_rule, tenant_id, created_by
  )
  SELECT
    'learning-paimon-quickstart',
    'learning/paimon',
    'SQL',
    'BATCH',
    'SQL_GATEWAY',
    'standalone',
    v_cluster_id,
    'CREATED',
    'PUBLISHED',
    v_quickstart_sql,
    '',
    '{"pipeline.name":"learning-paimon-quickstart","table.exec.resource.default-parallelism":"1"}',
    1,
    '学习示例 - Paimon 快速上手：创建订单表并写入少量数据。',
    'learning,paimon,batch,quickstart',
    v_channel_id,
    'FAILED',
    v_tenant_id,
    v_user_id
  WHERE NOT EXISTS (
    SELECT 1
    FROM rf_flink_job
    WHERE tenant_id = v_tenant_id
      AND job_name = 'learning-paimon-quickstart'
  );

  UPDATE rf_flink_job
  SET cluster_id = v_cluster_id,
      job_type = 'SQL',
      runtime_mode = 'BATCH',
      submit_type = 'SQL_GATEWAY',
      execution_mode = 'standalone',
      status = 'CREATED',
      publish_status = 'PUBLISHED',
      content = v_quickstart_sql,
      args = '',
      flink_config = '{"pipeline.name":"learning-paimon-quickstart","table.exec.resource.default-parallelism":"1"}',
      parallelism = 1,
      description = '学习示例 - Paimon 快速上手：创建订单表并写入少量数据。',
      job_tags = 'learning,paimon,batch,quickstart',
      alert_channel_id = v_channel_id,
      alert_rule = 'FAILED',
      updated_at = CURRENT_TIMESTAMP,
      deleted = 0
  WHERE tenant_id = v_tenant_id
    AND job_name = 'learning-paimon-quickstart';

  INSERT INTO rf_flink_job (
    job_name, job_group, job_type, runtime_mode, submit_type, execution_mode,
    cluster_id, status, publish_status, content, args, flink_config, parallelism,
    description, job_tags, alert_channel_id, alert_rule, tenant_id, created_by
  )
  SELECT
    'learning-paimon-insert-overwrite',
    'learning/paimon',
    'SQL',
    'BATCH',
    'SQL_GATEWAY',
    'standalone',
    v_cluster_id,
    'CREATED',
    'PUBLISHED',
    v_overwrite_sql,
    '',
    '{"pipeline.name":"learning-paimon-insert-overwrite","table.exec.resource.default-parallelism":"1"}',
    1,
    '学习示例 - Paimon 覆盖写入：使用 INSERT OVERWRITE 重算每日汇总。',
    'learning,paimon,batch,overwrite',
    v_channel_id,
    'FAILED',
    v_tenant_id,
    v_user_id
  WHERE NOT EXISTS (
    SELECT 1
    FROM rf_flink_job
    WHERE tenant_id = v_tenant_id
      AND job_name = 'learning-paimon-insert-overwrite'
  );

  UPDATE rf_flink_job
  SET cluster_id = v_cluster_id,
      job_type = 'SQL',
      runtime_mode = 'BATCH',
      submit_type = 'SQL_GATEWAY',
      execution_mode = 'standalone',
      status = 'CREATED',
      publish_status = 'PUBLISHED',
      content = v_overwrite_sql,
      args = '',
      flink_config = '{"pipeline.name":"learning-paimon-insert-overwrite","table.exec.resource.default-parallelism":"1"}',
      parallelism = 1,
      description = '学习示例 - Paimon 覆盖写入：使用 INSERT OVERWRITE 重算每日汇总。',
      job_tags = 'learning,paimon,batch,overwrite',
      alert_channel_id = v_channel_id,
      alert_rule = 'FAILED',
      updated_at = CURRENT_TIMESTAMP,
      deleted = 0
  WHERE tenant_id = v_tenant_id
    AND job_name = 'learning-paimon-insert-overwrite';

  INSERT INTO rf_flink_job (
    job_name, job_group, job_type, runtime_mode, submit_type, execution_mode,
    cluster_id, status, publish_status, content, args, flink_config, parallelism,
    description, job_tags, alert_channel_id, alert_rule, tenant_id, created_by
  )
  SELECT
    'learning-paimon-remove-orphan-files',
    'learning/paimon',
    'SQL',
    'BATCH',
    'SQL_GATEWAY',
    'standalone',
    v_cluster_id,
    'CREATED',
    'PUBLISHED',
    v_remove_orphan_sql,
    '',
    '{"pipeline.name":"learning-paimon-remove-orphan-files","table.exec.resource.default-parallelism":"1"}',
    1,
    '学习示例 - Paimon 维护：清理 quickstart_orders 表目录下的孤儿文件。',
    'learning,paimon,batch,maintenance',
    v_channel_id,
    'FAILED',
    v_tenant_id,
    v_user_id
  WHERE NOT EXISTS (
    SELECT 1
    FROM rf_flink_job
    WHERE tenant_id = v_tenant_id
      AND job_name = 'learning-paimon-remove-orphan-files'
  );

  UPDATE rf_flink_job
  SET cluster_id = v_cluster_id,
      job_type = 'SQL',
      runtime_mode = 'BATCH',
      submit_type = 'SQL_GATEWAY',
      execution_mode = 'standalone',
      status = 'CREATED',
      publish_status = 'PUBLISHED',
      content = v_remove_orphan_sql,
      main_class = NULL,
      args = '',
      flink_config = '{"pipeline.name":"learning-paimon-remove-orphan-files","table.exec.resource.default-parallelism":"1"}',
      parallelism = 1,
      jar_uri = NULL,
      description = '学习示例 - Paimon 维护：清理 quickstart_orders 表目录下的孤儿文件。',
      job_tags = 'learning,paimon,batch,maintenance',
      alert_channel_id = v_channel_id,
      alert_rule = 'FAILED',
      updated_at = CURRENT_TIMESTAMP,
      deleted = 0
  WHERE tenant_id = v_tenant_id
    AND job_name = 'learning-paimon-remove-orphan-files';

  INSERT INTO rf_flink_job (
    job_name, job_group, job_type, runtime_mode, submit_type, execution_mode,
    cluster_id, status, publish_status, content, main_class, args, flink_config,
    parallelism, jar_uri, description, doc_url, job_tags, alert_channel_id, alert_rule,
    tenant_id, created_by
  )
  SELECT
    'learning-flink-word-count-jar',
    'learning/flink',
    'JAR',
    'BATCH',
    'REST',
    'standalone',
    v_cluster_id,
    'CREATED',
    'PUBLISHED',
    v_word_count_jar_uri,
    'org.apache.flink.streaming.examples.wordcount.WordCount',
    '--execution-mode BATCH --output ' || v_word_count_output_uri,
    '{"pipeline.name":"learning-flink-word-count-jar"}',
    1,
    v_word_count_jar_uri,
    '学习示例 - Flink 官方 WordCount JAR：演示资源中心 JAR 作业的 REST 提交流程。',
    'https://nightlies.apache.org/flink/flink-docs-release-2.2/api/java/org/apache/flink/streaming/examples/wordcount/WordCount.html',
    'learning,flink,batch,jar,wordcount',
    v_channel_id,
    'FAILED',
    v_tenant_id,
    v_user_id
  WHERE NOT EXISTS (
    SELECT 1
    FROM rf_flink_job
    WHERE tenant_id = v_tenant_id
      AND job_name = 'learning-flink-word-count-jar'
  );

  UPDATE rf_flink_job
  SET cluster_id = v_cluster_id,
      job_type = 'JAR',
      runtime_mode = 'BATCH',
      submit_type = 'REST',
      execution_mode = 'standalone',
      status = 'CREATED',
      publish_status = 'PUBLISHED',
      content = v_word_count_jar_uri,
      main_class = 'org.apache.flink.streaming.examples.wordcount.WordCount',
      args = '--execution-mode BATCH --output ' || v_word_count_output_uri,
      flink_config = '{"pipeline.name":"learning-flink-word-count-jar"}',
      parallelism = 1,
      jar_uri = v_word_count_jar_uri,
      description = '学习示例 - Flink 官方 WordCount JAR：演示资源中心 JAR 作业的 REST 提交流程。',
      doc_url = 'https://nightlies.apache.org/flink/flink-docs-release-2.2/api/java/org/apache/flink/streaming/examples/wordcount/WordCount.html',
      job_tags = 'learning,flink,batch,jar,wordcount',
      alert_channel_id = v_channel_id,
      alert_rule = 'FAILED',
      updated_at = CURRENT_TIMESTAMP,
      deleted = 0
  WHERE tenant_id = v_tenant_id
    AND job_name = 'learning-flink-word-count-jar';

  INSERT INTO rf_flink_job (
    job_name, job_group, job_type, runtime_mode, submit_type, execution_mode,
    cluster_id, status, publish_status, content, args, flink_config, parallelism,
    description, job_tags, alert_channel_id, alert_rule, tenant_id, created_by
  )
  SELECT
    'learning-ods-order-events',
    'learning/ods-dwd-dws',
    'SQL',
    'BATCH',
    'SQL_GATEWAY',
    'standalone',
    v_cluster_id,
    'CREATED',
    'PUBLISHED',
    v_ods_sql,
    '',
    '{"pipeline.name":"learning-ods-order-events","table.exec.resource.default-parallelism":"1"}',
    1,
    '学习示例 - ODS：写入 Paimon 原始订单事件表。',
    'learning,paimon,batch,ods',
    v_channel_id,
    'FAILED',
    v_tenant_id,
    v_user_id
  WHERE NOT EXISTS (
    SELECT 1
    FROM rf_flink_job
    WHERE tenant_id = v_tenant_id
      AND job_name = 'learning-ods-order-events'
  );

  UPDATE rf_flink_job
  SET cluster_id = v_cluster_id,
      job_type = 'SQL',
      runtime_mode = 'BATCH',
      submit_type = 'SQL_GATEWAY',
      execution_mode = 'standalone',
      status = 'CREATED',
      publish_status = 'PUBLISHED',
      content = v_ods_sql,
      args = '',
      flink_config = '{"pipeline.name":"learning-ods-order-events","table.exec.resource.default-parallelism":"1"}',
      parallelism = 1,
      description = '学习示例 - ODS：写入 Paimon 原始订单事件表。',
      job_tags = 'learning,paimon,batch,ods',
      alert_channel_id = v_channel_id,
      alert_rule = 'FAILED',
      updated_at = CURRENT_TIMESTAMP,
      deleted = 0
  WHERE tenant_id = v_tenant_id
    AND job_name = 'learning-ods-order-events';

  SELECT id INTO v_ods_job_id
  FROM rf_flink_job
  WHERE tenant_id = v_tenant_id
    AND job_name = 'learning-ods-order-events'
    AND deleted = 0
  ORDER BY id
  LIMIT 1;

  INSERT INTO rf_flink_job (
    job_name, job_group, job_type, runtime_mode, submit_type, execution_mode,
    cluster_id, status, publish_status, content, args, flink_config, parallelism,
    description, job_tags, alert_channel_id, alert_rule, tenant_id, created_by
  )
  SELECT
    'learning-dwd-paid-orders',
    'learning/ods-dwd-dws',
    'SQL',
    'BATCH',
    'SQL_GATEWAY',
    'standalone',
    v_cluster_id,
    'CREATED',
    'PUBLISHED',
    v_dwd_sql,
    '',
    '{"pipeline.name":"learning-dwd-paid-orders","table.exec.resource.default-parallelism":"1"}',
    1,
    '学习示例 - DWD：过滤有效支付订单，形成清洗事实表。',
    'learning,paimon,batch,dwd',
    v_channel_id,
    'FAILED',
    v_tenant_id,
    v_user_id
  WHERE NOT EXISTS (
    SELECT 1
    FROM rf_flink_job
    WHERE tenant_id = v_tenant_id
      AND job_name = 'learning-dwd-paid-orders'
  );

  UPDATE rf_flink_job
  SET cluster_id = v_cluster_id,
      job_type = 'SQL',
      runtime_mode = 'BATCH',
      submit_type = 'SQL_GATEWAY',
      execution_mode = 'standalone',
      status = 'CREATED',
      publish_status = 'PUBLISHED',
      content = v_dwd_sql,
      args = '',
      flink_config = '{"pipeline.name":"learning-dwd-paid-orders","table.exec.resource.default-parallelism":"1"}',
      parallelism = 1,
      description = '学习示例 - DWD：过滤有效支付订单，形成清洗事实表。',
      job_tags = 'learning,paimon,batch,dwd',
      alert_channel_id = v_channel_id,
      alert_rule = 'FAILED',
      updated_at = CURRENT_TIMESTAMP,
      deleted = 0
  WHERE tenant_id = v_tenant_id
    AND job_name = 'learning-dwd-paid-orders';

  SELECT id INTO v_dwd_job_id
  FROM rf_flink_job
  WHERE tenant_id = v_tenant_id
    AND job_name = 'learning-dwd-paid-orders'
    AND deleted = 0
  ORDER BY id
  LIMIT 1;

  INSERT INTO rf_flink_job (
    job_name, job_group, job_type, runtime_mode, submit_type, execution_mode,
    cluster_id, status, publish_status, content, args, flink_config, parallelism,
    description, job_tags, alert_channel_id, alert_rule, tenant_id, created_by
  )
  SELECT
    'learning-dws-daily-sales',
    'learning/ods-dwd-dws',
    'SQL',
    'BATCH',
    'SQL_GATEWAY',
    'standalone',
    v_cluster_id,
    'CREATED',
    'PUBLISHED',
    v_dws_sql,
    '',
    '{"pipeline.name":"learning-dws-daily-sales","table.exec.resource.default-parallelism":"1"}',
    1,
    '学习示例 - DWS：按日期汇总订单数、买家数和销售额。',
    'learning,paimon,batch,dws',
    v_channel_id,
    'FAILED',
    v_tenant_id,
    v_user_id
  WHERE NOT EXISTS (
    SELECT 1
    FROM rf_flink_job
    WHERE tenant_id = v_tenant_id
      AND job_name = 'learning-dws-daily-sales'
  );

  UPDATE rf_flink_job
  SET cluster_id = v_cluster_id,
      job_type = 'SQL',
      runtime_mode = 'BATCH',
      submit_type = 'SQL_GATEWAY',
      execution_mode = 'standalone',
      status = 'CREATED',
      publish_status = 'PUBLISHED',
      content = v_dws_sql,
      args = '',
      flink_config = '{"pipeline.name":"learning-dws-daily-sales","table.exec.resource.default-parallelism":"1"}',
      parallelism = 1,
      description = '学习示例 - DWS：按日期汇总订单数、买家数和销售额。',
      job_tags = 'learning,paimon,batch,dws',
      alert_channel_id = v_channel_id,
      alert_rule = 'FAILED',
      updated_at = CURRENT_TIMESTAMP,
      deleted = 0
  WHERE tenant_id = v_tenant_id
    AND job_name = 'learning-dws-daily-sales';

  SELECT id INTO v_dws_job_id
  FROM rf_flink_job
  WHERE tenant_id = v_tenant_id
    AND job_name = 'learning-dws-daily-sales'
    AND deleted = 0
  ORDER BY id
  LIMIT 1;

  DELETE FROM rf_flink_job_version v
  USING rf_flink_job j
  WHERE v.job_id = j.id
    AND j.tenant_id = v_tenant_id
    AND j.job_name IN (
      'learning-paimon-quickstart',
      'learning-paimon-insert-overwrite',
      'learning-paimon-remove-orphan-files',
      'learning-flink-word-count-jar',
      'learning-ods-order-events',
      'learning-dwd-paid-orders',
      'learning-dws-daily-sales'
    );

  INSERT INTO rf_flink_job_version (
    job_id, version_no, version_name, snapshot_json, remark, tenant_id, created_by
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
      'status', j.status,
      'publishStatus', j.publish_status,
      'content', j.content,
      'mainClass', j.main_class,
      'args', j.args,
      'flinkConfig', j.flink_config,
      'parallelism', j.parallelism,
      'jarUri', j.jar_uri,
      'dependencyRefs', j.dependency_refs,
      'description', j.description,
      'docUrl', j.doc_url,
      'jobTags', j.job_tags,
      'alertChannelId', j.alert_channel_id,
      'alertRule', j.alert_rule,
      'createdAt', j.created_at,
      'updatedAt', j.updated_at
    )::text,
    '系统初始化学习示例版本',
    j.tenant_id,
    v_user_id
  FROM rf_flink_job j
  WHERE j.tenant_id = v_tenant_id
    AND j.job_name IN (
      'learning-paimon-quickstart',
      'learning-paimon-insert-overwrite',
      'learning-paimon-remove-orphan-files',
      'learning-flink-word-count-jar',
      'learning-ods-order-events',
      'learning-dwd-paid-orders',
      'learning-dws-daily-sales'
    );

  SELECT id INTO v_workflow_id
  FROM rf_scheduler_workflow
  WHERE tenant_id = v_tenant_id
    AND workflow_name = 'learning-paimon-ods-dwd-dws'
    AND deleted = 0
  LIMIT 1;

  IF v_workflow_id IS NULL THEN
    INSERT INTO rf_scheduler_workflow (
      workflow_name, description, cron, period, timezone, status, execution_mode,
      failure_strategy, concurrent_policy, alert_channel_id, tenant_id, created_by
    )
    VALUES (
      'learning-paimon-ods-dwd-dws',
      '学习示例：使用 Paimon 串联 ODS -> DWD -> DWS 三层批处理作业，演示作业依赖编排和分层建模。',
      NULL,
      '手动触发 / 每日批处理',
      v_timezone,
      'PAUSED',
      'TOPOLOGY',
      'BLOCK_ALL',
      'SERIAL_RUNS',
      v_channel_id,
      v_tenant_id,
      v_user_id
    )
    RETURNING id INTO v_workflow_id;
  ELSE
    UPDATE rf_scheduler_workflow
    SET description = '学习示例：使用 Paimon 串联 ODS -> DWD -> DWS 三层批处理作业，演示作业依赖编排和分层建模。',
        cron = NULL,
        period = '手动触发 / 每日批处理',
        timezone = v_timezone,
        status = 'PAUSED',
        execution_mode = 'TOPOLOGY',
        failure_strategy = 'BLOCK_ALL',
        concurrent_policy = 'SERIAL_RUNS',
        alert_channel_id = v_channel_id,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = v_workflow_id;
  END IF;

  UPDATE rf_scheduler_workflow_node
  SET deleted = 1, updated_at = CURRENT_TIMESTAMP
  WHERE workflow_id = v_workflow_id
    AND tenant_id = v_tenant_id;

  UPDATE rf_scheduler_workflow_edge
  SET deleted = 1, updated_at = CURRENT_TIMESTAMP
  WHERE workflow_id = v_workflow_id
    AND tenant_id = v_tenant_id;

  UPDATE rf_scheduler_workflow_variable
  SET deleted = 1, updated_at = CURRENT_TIMESTAMP
  WHERE workflow_id = v_workflow_id
    AND tenant_id = v_tenant_id;

  INSERT INTO rf_scheduler_workflow_node (
    workflow_id, node_key, flink_job_id, job_name, job_type, max_retries,
    retry_interval, timeout_minutes, on_timeout, execution_enabled, position_x, position_y, tenant_id
  )
  VALUES
    (v_workflow_id, 'ods_order_events', v_ods_job_id, 'learning-ods-order-events', 'SQL', 1, 60, 30, 'ALARM_ONLY', TRUE, 80, 180, v_tenant_id),
    (v_workflow_id, 'dwd_paid_orders', v_dwd_job_id, 'learning-dwd-paid-orders', 'SQL', 1, 60, 30, 'ALARM_ONLY', TRUE, 380, 270, v_tenant_id),
    (v_workflow_id, 'dws_daily_sales', v_dws_job_id, 'learning-dws-daily-sales', 'SQL', 1, 60, 30, 'ALARM_ONLY', TRUE, 680, 180, v_tenant_id);

  INSERT INTO rf_scheduler_workflow_edge (
    workflow_id, from_node_key, to_node_key, strategy, tenant_id
  )
  VALUES
    (v_workflow_id, 'ods_order_events', 'dwd_paid_orders', 'WAIT_SUCCESS', v_tenant_id),
    (v_workflow_id, 'dwd_paid_orders', 'dws_daily_sales', 'WAIT_SUCCESS', v_tenant_id);

  INSERT INTO rf_scheduler_workflow_variable (
    workflow_id, variable_key, variable_value, tenant_id
  )
  VALUES
    (v_workflow_id, 'biz_date', '${yyyy-MM-dd}', v_tenant_id);

  SELECT id INTO v_version_id
  FROM rf_scheduler_workflow_version
  WHERE workflow_id = v_workflow_id
    AND tenant_id = v_tenant_id
    AND version_no = 1
    AND deleted = 0
  LIMIT 1;

  IF v_version_id IS NULL THEN
    INSERT INTO rf_scheduler_workflow_version (
      workflow_id, version_no, version_name, snapshot_json, remark, tenant_id, created_by
    )
    VALUES (
      v_workflow_id,
      1,
      'V1',
      '{}',
      '系统初始化 Paimon ODS/DWD/DWS 学习编排版本',
      v_tenant_id,
      v_user_id
    )
    RETURNING id INTO v_version_id;
  END IF;

  UPDATE rf_scheduler_workflow_version
  SET version_name = 'V1',
      snapshot_json = jsonb_build_object(
        'workflow', jsonb_build_object(
          'id', v_workflow_id,
          'workflowName', 'learning-paimon-ods-dwd-dws',
          'description', '学习示例：使用 Paimon 串联 ODS -> DWD -> DWS 三层批处理作业，演示作业依赖编排和分层建模。',
          'cron', NULL,
          'period', '手动触发 / 每日批处理',
          'timezone', v_timezone,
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
            'nodeKey', 'ods_order_events',
            'flinkJobId', v_ods_job_id,
            'jobName', 'learning-ods-order-events',
            'jobType', 'SQL',
            'maxRetries', 1,
            'retryInterval', 60,
            'timeoutMinutes', 30,
            'onTimeout', 'ALARM_ONLY',
            'executionEnabled', TRUE,
            'positionX', 80,
            'positionY', 180
          ),
          jsonb_build_object(
            'nodeKey', 'dwd_paid_orders',
            'flinkJobId', v_dwd_job_id,
            'jobName', 'learning-dwd-paid-orders',
            'jobType', 'SQL',
            'maxRetries', 1,
            'retryInterval', 60,
            'timeoutMinutes', 30,
            'onTimeout', 'ALARM_ONLY',
            'executionEnabled', TRUE,
            'positionX', 380,
            'positionY', 270
          ),
          jsonb_build_object(
            'nodeKey', 'dws_daily_sales',
            'flinkJobId', v_dws_job_id,
            'jobName', 'learning-dws-daily-sales',
            'jobType', 'SQL',
            'maxRetries', 1,
            'retryInterval', 60,
            'timeoutMinutes', 30,
            'onTimeout', 'ALARM_ONLY',
            'executionEnabled', TRUE,
            'positionX', 680,
            'positionY', 180
          )
        ),
        'edges', jsonb_build_array(
          jsonb_build_object(
            'fromNodeKey', 'ods_order_events',
            'toNodeKey', 'dwd_paid_orders',
            'strategy', 'WAIT_SUCCESS'
          ),
          jsonb_build_object(
            'fromNodeKey', 'dwd_paid_orders',
            'toNodeKey', 'dws_daily_sales',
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
      remark = '系统初始化 Paimon ODS/DWD/DWS 学习编排版本',
      created_by = v_user_id,
      updated_at = CURRENT_TIMESTAMP
  WHERE id = v_version_id;
END $$;
