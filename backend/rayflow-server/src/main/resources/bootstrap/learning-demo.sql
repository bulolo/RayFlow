DO $$
DECLARE
  v_tenant_id BIGINT;
  v_user_id BIGINT;
  v_cluster_id BIGINT;
  v_channel_id BIGINT;
  v_workflow_id BIGINT;
  v_shell_workflow_id BIGINT;
  v_stream_workflow_id BIGINT;
  v_shell_job_id BIGINT;
  v_stream_job1_id BIGINT;
  v_stream_job2_id BIGINT;
  v_learning_server_id BIGINT;
  v_version_id BIGINT;
  v_seed_workflow_definition BOOLEAN := FALSE;
  v_ods_job_id BIGINT;
  v_dwd_job_id BIGINT;
  v_dws_job_id BIGINT;
  v_paimon_warehouse TEXT;
  v_word_count_jar_uri TEXT;
  v_udf_jar_resource_id BIGINT;
  v_udf_version TEXT := '1.0.0';
  v_udf_source_code TEXT;
  v_udf_preview_sql TEXT;
  v_udf_job_sql TEXT;
  v_checkpoint_sql TEXT;
  v_word_count_output_uri TEXT;
  v_quickstart_sql TEXT;
  v_http_post_sql TEXT;
  v_http_get_sql TEXT;
  v_overwrite_sql TEXT;
  v_remove_orphan_sql TEXT;
  v_ods_sql TEXT;
  v_dwd_sql TEXT;
  v_dws_sql TEXT;
  v_preview_select_values_sql TEXT;
  v_preview_select_bounded_sql TEXT;
  v_preview_insert_sql TEXT;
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

  SELECT id INTO v_learning_server_id
  FROM rf_server_connection
  WHERE tenant_id = v_tenant_id
    AND connection_name = 'learning-worker'
    AND deleted = 0
  LIMIT 1;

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

  SELECT id INTO v_udf_jar_resource_id
  FROM rf_flink_jar_resource
  WHERE resource_scope = 'PLATFORM'
    AND resource_name = 'flink-learning-udf'
    AND resource_version = v_udf_version
    AND status = 'ACTIVE'
    AND deleted = 0
  LIMIT 1;

  IF v_udf_jar_resource_id IS NULL THEN
    RAISE EXCEPTION 'flink-learning-udf 示例 JAR 资源不存在，无法初始化 UDF 学习示例';
  END IF;

  v_udf_source_code := $java$
package com.rayflow.learning.udf;

import org.apache.flink.table.functions.ScalarFunction;
import java.util.Locale;

public final class TextTransformFunction extends ScalarFunction {
    public String eval(String operation, String value) {
        if (value == null) return null;
        if (operation == null) throw new IllegalArgumentException("operation must not be null");
        return switch (operation.toUpperCase(Locale.ROOT)) {
            case "UPPER" -> value.toUpperCase(Locale.ROOT);
            case "LOWER" -> value.toLowerCase(Locale.ROOT);
            case "TRIM" -> value.trim();
            case "NORMALIZE" -> value.trim().toLowerCase(Locale.ROOT);
            default -> throw new IllegalArgumentException("Unsupported operation: " + operation);
        };
    }

    // Retained for the original learning SQL examples.
    public String eval(String value) {
        return eval("NORMALIZE", value);
    }
}
$java$;

  v_udf_preview_sql := $job$
CREATE TEMPORARY FUNCTION learning_text_transform AS 'com.rayflow.learning.udf.TextTransformFunction';
SELECT
  learning_text_transform('UPPER', '  RayFlow UDF  ') AS uppercase_value,
  learning_text_transform('LOWER', '  RayFlow UDF  ') AS lowercase_value,
  learning_text_transform('TRIM', '  RayFlow UDF  ') AS trimmed_value,
  learning_text_transform('NORMALIZE', '  RayFlow UDF  ') AS normalized_value;
$job$;

  v_udf_job_sql := $job$
SET 'execution.runtime-mode' = 'batch';
${rayflow-paimon-catalog}

CREATE TEMPORARY FUNCTION learning_text_transform AS 'com.rayflow.learning.udf.TextTransformFunction';
CREATE DATABASE IF NOT EXISTS learning;
CREATE TABLE IF NOT EXISTS learning.udf_demo_results (
  demo_id BIGINT,
  normalized_value STRING,
  PRIMARY KEY (demo_id) NOT ENFORCED
) WITH (
  'bucket' = '1',
  'file.format' = 'parquet'
);
INSERT INTO learning.udf_demo_results
SELECT 1, learning_text_transform('  RayFlow UDF  ');
$job$;

  v_checkpoint_sql := $job$
-- Checkpoint 学习示例：DataGen 持续产生数据，按 user_id 聚合形成有状态算子。
-- 将作业部署到配置了 S3 Checkpoint 根路径的 Flink Runtime，等待 Checkpoints 页面显示完成记录。
SET 'execution.runtime-mode' = 'streaming';

CREATE TEMPORARY TABLE checkpoint_source (
  user_id BIGINT,
  amount BIGINT
) WITH (
  'connector' = 'datagen',
  'rows-per-second' = '5',
  'fields.user_id.kind' = 'random',
  'fields.user_id.min' = '1',
  'fields.user_id.max' = '10',
  'fields.amount.kind' = 'random',
  'fields.amount.min' = '1',
  'fields.amount.max' = '100'
);

CREATE TEMPORARY TABLE checkpoint_sink (
  user_id BIGINT,
  event_count BIGINT,
  total_amount BIGINT
) WITH (
  'connector' = 'blackhole'
);

INSERT INTO checkpoint_sink
SELECT user_id, COUNT(*) AS event_count, SUM(amount) AS total_amount
FROM checkpoint_source
GROUP BY user_id;
$job$;

  UPDATE rf_job
  SET content = v_udf_preview_sql,
      dependency_refs = v_udf_jar_resource_id::text,
      description = '已绑定 Learning UDF JAR。先查看 SQL 中的函数注册语句，再运行示例；自定义 UDF 先发布并在 SQL 作业配置中添加 JAR 依赖，然后注册和调用函数。',
      updated_at = CURRENT_TIMESTAMP
  WHERE tenant_id = v_tenant_id
    AND job_name = 'learning-flink-udf-preview'
    AND job_tags = 'learning,flink,udf,preview'
    AND content LIKE '%CREATE TEMPORARY FUNCTION learning_normalize AS ''com.rayflow.learning.udf.NormalizeFunction'';%';

  UPDATE rf_job
  SET content = v_udf_job_sql,
      dependency_refs = v_udf_jar_resource_id::text,
      updated_at = CURRENT_TIMESTAMP
  WHERE tenant_id = v_tenant_id
    AND job_name = 'learning-flink-udf-write'
    AND job_tags = 'learning,flink,udf,paimon,batch'
    AND content LIKE '%CREATE TEMPORARY FUNCTION learning_normalize AS ''com.rayflow.learning.udf.NormalizeFunction'';%';

  v_word_count_output_uri := regexp_replace(
    v_word_count_jar_uri,
    '^s3://([^/]+)/.*$',
    's3://\1/outputs/${tenantSlug}/jobs/${jobName}/${executionId}'
  );

  v_timezone := COALESCE(NULLIF(current_setting('rayflow.timezone', true), ''), 'Asia/Shanghai');

  v_preview_select_values_sql := $job$
-- 【示例 1：持续新增 +I】从“运行草稿”菜单选择“调试预览”，观察数据稳定流入。
-- 【预期结果】Changelog 持续且只出现 +I；“当前结果”滚动显示最新 50 条，event_id 持续增大。
-- 【验证点】验证完整 INSERT Planner、纯追加流和 Preview Sink 的持续增量抓取；观察完成后请点击“停止调试”。
-- 【Preview Sink】保留完整 INSERT INTO ... SELECT，只把原 BlackHole 目标替换为 RayFlow Preview Sink。
CREATE TEMPORARY TABLE preview_append_source (
  event_id BIGINT,
  payload STRING
) WITH (
  'connector' = 'datagen',
  'rows-per-second' = '2',
  'fields.event_id.kind' = 'sequence',
  'fields.event_id.start' = '1',
  'fields.event_id.end' = '1000000',
  'fields.payload.length' = '16'
);

CREATE TEMPORARY TABLE preview_append_target (
  event_id BIGINT,
  payload STRING
) WITH (
  'connector' = 'blackhole'
);

INSERT INTO preview_append_target
SELECT event_id, payload
FROM preview_append_source;
$job$;

  v_preview_select_bounded_sql := $job$
-- 【示例 2：修改 -U/+U】从“运行草稿”菜单选择“调试预览”，观察两个结果视图。
-- 【预期结果】每个 bucket 首次出现 +I，计数增长时持续产生 -U/+U；“当前结果”始终只有 3 个 bucket 的最新计数。
-- 【验证点】验证流式增量拉取和不重复跑数据的 Changelog/当前结果双视图；观察完成后请点击“停止调试”。
-- 【Preview Sink】SELECT 的变更流直接进入 RayFlow Preview Sink，不写入任何业务表。
CREATE TEMPORARY TABLE preview_bounded_source (
  bucket_id INT
) WITH (
  'connector' = 'datagen',
  'rows-per-second' = '2',
  'fields.bucket_id.kind' = 'random',
  'fields.bucket_id.min' = '1',
  'fields.bucket_id.max' = '3'
);

SELECT bucket_id, COUNT(*) AS event_count
FROM preview_bounded_source
GROUP BY bucket_id;
$job$;

  v_preview_insert_sql := $job$
-- 【示例 3：删除 -D】从“运行草稿”菜单选择“调试预览”；不要选择“正常运行草稿”。
-- 【预期结果】动态 Top-3 会产生 +I，并在新高分进入榜单时撤回旧记录，可在 Changelog 观察 -D（也可能伴随 -U/+U 排名变化）。
-- 【验证点】验证 INSERT 完整 Planner、目标列映射，以及调试时把 BlackHole 替换为 Preview Sink，不写真实目标。
-- 【Preview Sink】保留完整 INSERT INTO ... SELECT，只替换原目标 Sink；观察完成后请点击“停止调试”。
CREATE TEMPORARY TABLE preview_rank_source (
  event_id BIGINT,
  score INT
) WITH (
  'connector' = 'datagen',
  'rows-per-second' = '2',
  'fields.event_id.kind' = 'sequence',
  'fields.event_id.start' = '1',
  'fields.event_id.end' = '1000000',
  'fields.score.kind' = 'random',
  'fields.score.min' = '1',
  'fields.score.max' = '1000000'
);

CREATE TEMPORARY TABLE preview_insert_target (
  event_id BIGINT,
  score INT,
  rank_no BIGINT,
  PRIMARY KEY (event_id) NOT ENFORCED
) WITH (
  'connector' = 'blackhole'
);

INSERT INTO preview_insert_target (rank_no, event_id, score)
SELECT rank_no, event_id, score
FROM (
  SELECT
    event_id,
    score,
    ROW_NUMBER() OVER (ORDER BY score DESC) AS rank_no
  FROM preview_rank_source
)
WHERE rank_no <= 3;
$job$;

  v_http_post_sql := $job$
-- POST 请求体中的 GraphQL query 按洲代码查询已有数据。EU 表示欧洲。
SET 'execution.runtime-mode' = 'batch';

${rayflow-paimon-catalog}

CREATE DATABASE IF NOT EXISTS learning;

CREATE TEMPORARY TABLE countries_response (
  code STRING,
  name STRING,
  continent ROW<code STRING, name STRING>
) WITH (
  'connector' = 'rayflow-http-batch',
  'http.url' = 'https://countries.trevorblades.com/',
  'http.method' = 'POST',
  'http.request.headers' = '{"Content-Type":"application/json"}',
  'http.request.body' = '{"query":"query EuropeanCountries($continent: String!) { countries(filter: {continent: {eq: $continent}}) { code name continent { code name } } }","variables":{"continent":"EU"}}',
  'http.response.records.path' = '$.data.countries'
);

CREATE TABLE IF NOT EXISTS learning.http_post_europe_countries (
  country_code STRING,
  country_name STRING,
  continent_code STRING,
  continent_name STRING,
  PRIMARY KEY (country_code) NOT ENFORCED
) WITH ('bucket' = '1');

INSERT INTO learning.http_post_europe_countries
SELECT code, name, continent.code, continent.name FROM countries_response;
$job$;

  INSERT INTO rf_job (
    job_name, job_group, job_type, runtime_mode, submit_type, execution_mode,
    cluster_id, status, publish_status, content, args, flink_config, parallelism,
    description, doc_url, job_tags, alert_channel_id, alert_rule, tenant_id, created_by
  )
  SELECT
    'learning-http-post-to-paimon', 'learning/flink', 'SQL', 'BATCH', 'REST', 'standalone',
    v_cluster_id, 'CREATED', 'PUBLISHED', v_http_post_sql, '',
    '{"table.exec.resource.default-parallelism":"1"}', 1,
    '学习示例 - HTTP POST 只读查询：在请求体指定欧洲，读取国家和地区后写入 learning.http_post_europe_countries。',
    'https://github.com/trevorblades/countries', 'learning,http,post,flink,paimon,batch', v_channel_id, 'FAILED', v_tenant_id, v_user_id
  WHERE NOT EXISTS (
    SELECT 1 FROM rf_job WHERE tenant_id = v_tenant_id AND job_name = 'learning-http-post-to-paimon'
  );

  v_http_get_sql := $job$
SET 'execution.runtime-mode' = 'batch';

${rayflow-paimon-catalog}

CREATE DATABASE IF NOT EXISTS learning;

CREATE TEMPORARY TABLE countries_response (
  code STRING,
  name STRING,
  continent ROW<code STRING, name STRING>
) WITH (
  'connector' = 'rayflow-http-batch',
  'http.url' = 'https://countries.trevorblades.com/',
  'http.method' = 'GET',
  'http.request.query' = '{"query":"query AllCountries { countries { code name continent { code name } } }"}',
  'http.response.records.path' = '$.data.countries'
);

CREATE TABLE IF NOT EXISTS learning.http_get_countries (
  country_code STRING,
  country_name STRING,
  continent_code STRING,
  continent_name STRING,
  PRIMARY KEY (country_code) NOT ENFORCED
) WITH ('bucket' = '1');

INSERT INTO learning.http_get_countries
SELECT code, name, continent.code, continent.name FROM countries_response;
$job$;

  INSERT INTO rf_job (
    job_name, job_group, job_type, runtime_mode, submit_type, execution_mode,
    cluster_id, status, publish_status, content, args, flink_config, parallelism,
    description, doc_url, job_tags, alert_channel_id, alert_rule, tenant_id, created_by
  )
  SELECT
    'learning-http-get-to-paimon', 'learning/flink', 'SQL', 'BATCH', 'REST', 'standalone',
    v_cluster_id, 'CREATED', 'PUBLISHED', v_http_get_sql, '',
    '{"table.exec.resource.default-parallelism":"1"}', 1,
    '学习示例 - HTTP GET：通过 URL 查询参数读取国家和地区目录，写入 learning.http_get_countries。',
    'https://github.com/trevorblades/countries', 'learning,http,get,query,flink,paimon,batch', v_channel_id, 'FAILED', v_tenant_id, v_user_id
  WHERE NOT EXISTS (
    SELECT 1 FROM rf_job WHERE tenant_id = v_tenant_id AND job_name = 'learning-http-get-to-paimon'
  );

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

  -- 仅升级系统内置的旧版 Preview Demo；用户自行改写后的内容不会被覆盖。
  UPDATE rf_job
  SET content = v_preview_select_values_sql, updated_at = CURRENT_TIMESTAMP
  WHERE tenant_id = v_tenant_id
    AND job_name = 'learning-preview-select-values'
    AND job_tags = 'learning,preview,select,values'
    AND content LIKE '%-- 调试预览 / SELECT：固定 10 行%';

  UPDATE rf_job
  SET content = v_preview_select_bounded_sql, updated_at = CURRENT_TIMESTAMP
  WHERE tenant_id = v_tenant_id
    AND job_name = 'learning-preview-select-bounded'
    AND job_tags = 'learning,preview,select,datagen,bounded'
    AND content LIKE '%-- 调试预览 / SELECT：有限 DataGen%';

  UPDATE rf_job
  SET content = v_preview_insert_sql, updated_at = CURRENT_TIMESTAMP
  WHERE tenant_id = v_tenant_id
    AND job_name = 'learning-preview-insert-mapping'
    AND job_tags = 'learning,preview,insert,mapping'
    AND content LIKE '%-- 调试预览 / INSERT：调试时真实 blackhole%';

  -- 为已初始化且仍保持系统示例内容的版本补充 Preview Sink 路由说明。
  UPDATE rf_job
  SET content = v_preview_select_values_sql, updated_at = CURRENT_TIMESTAMP
  WHERE tenant_id = v_tenant_id
    AND job_name = 'learning-preview-select-values'
    AND job_tags = 'learning,preview,select,values'
    AND content LIKE '%【验证点】验证 SELECT/VALUES 预览、中文与 DECIMAL/NULL 类型、结果表列宽拖动及横向滚动。%'
    AND content NOT LIKE '%【Preview Sink】%';

  UPDATE rf_job
  SET content = v_preview_select_bounded_sql, updated_at = CURRENT_TIMESTAMP
  WHERE tenant_id = v_tenant_id
    AND job_name = 'learning-preview-select-bounded'
    AND job_tags = 'learning,preview,select,datagen,bounded'
    AND content LIKE '%【验证点】验证带 DDL 的 SELECT、有限 Source 自然结束%'
    AND content NOT LIKE '%【Preview Sink】%';

  UPDATE rf_job
  SET content = v_preview_insert_sql, updated_at = CURRENT_TIMESTAMP
  WHERE tenant_id = v_tenant_id
    AND job_name = 'learning-preview-insert-mapping'
    AND job_tags = 'learning,preview,insert,mapping'
    AND content LIKE '%【验证点】调试时 BlackHole 被 RayFlow Preview Sink 替换%'
    AND content NOT LIKE '%【Preview Sink】%';

  -- 将仍保持上一版系统内容的 Preview Demo 升级为新增/修改/删除 Changelog 教程。
  UPDATE rf_job
  SET content = v_preview_select_values_sql,
      description = '调试预览示例 1/3 - 纯 INSERT 追加流：持续产生 +I。',
      runtime_mode = 'STREAMING', updated_at = CURRENT_TIMESTAMP
  WHERE tenant_id = v_tenant_id
    AND job_name = 'learning-preview-select-values'
    AND job_tags = 'learning,preview,select,values'
    AND content LIKE '%【预期结果】返回 10 行、5 列%';

  UPDATE rf_job
  SET content = v_preview_select_values_sql,
      description = '调试预览示例 1/3 - 纯 INSERT 追加流：持续产生 +I。',
      runtime_mode = 'STREAMING', updated_at = CURRENT_TIMESTAMP
  WHERE tenant_id = v_tenant_id
    AND job_name = 'learning-preview-select-values'
    AND job_tags = 'learning,preview,select,values'
    AND content LIKE '%【示例 1：新增 +I】%';

  UPDATE rf_job
  SET content = v_preview_select_bounded_sql,
      description = '调试预览示例 2/3 - 修改事件：聚合计数持续产生 -U/+U。',
      runtime_mode = 'STREAMING', updated_at = CURRENT_TIMESTAMP
  WHERE tenant_id = v_tenant_id
    AND job_name = 'learning-preview-select-bounded'
    AND job_tags = 'learning,preview,select,datagen,bounded'
    AND content LIKE '%【预期结果】返回 10 行、2 列%';

  UPDATE rf_job
  SET content = v_preview_insert_sql,
      description = '调试预览示例 3/3 - 删除事件：INSERT Top-N 产生 -D 并替换为 Preview Sink。',
      runtime_mode = 'STREAMING', updated_at = CURRENT_TIMESTAMP
  WHERE tenant_id = v_tenant_id
    AND job_name = 'learning-preview-insert-mapping'
    AND job_tags = 'learning,preview,insert,mapping'
    AND content LIKE '%【预期结果】返回 10 行、3 列%';

  INSERT INTO rf_job (
    job_name, job_group, job_type, runtime_mode, submit_type, execution_mode,
    cluster_id, status, publish_status, content, args, flink_config, parallelism,
    description, job_tags, alert_channel_id, alert_rule, tenant_id, created_by
  )
  SELECT
    'learning-flink-checkpoint', 'learning/flink-checkpoint', 'SQL', 'STREAMING', 'SQL_GATEWAY', 'standalone',
    v_cluster_id, 'CREATED', 'PUBLISHED', v_checkpoint_sql, '',
    '{"execution.checkpointing.interval":"10 s","execution.checkpointing.min-pause":"2 s"}', 1,
    '持续 DataGen 流经按 user_id 分组的有状态聚合，每 10 秒触发 Checkpoint。部署到启用了 S3 Checkpoint 的 Kubernetes Runtime 后，在作业 Checkpoints 面板和对应 S3 桶中验证完成记录。',
    'learning,flink,streaming,checkpoint,datagen', v_channel_id, 'FAILED', v_tenant_id, v_user_id
  WHERE NOT EXISTS (
    SELECT 1 FROM rf_job
    WHERE tenant_id = v_tenant_id AND job_name = 'learning-flink-checkpoint'
  );

  INSERT INTO rf_job (
    job_name, job_group, job_type, runtime_mode, submit_type, execution_mode,
    cluster_id, status, publish_status, content, args, flink_config, parallelism,
    description, job_tags, alert_channel_id, alert_rule, tenant_id, created_by
  )
  SELECT
    'learning-preview-select-values', 'learning/preview', 'SQL', 'STREAMING', 'SQL_GATEWAY', 'standalone',
    v_cluster_id, 'CREATED', 'PUBLISHED', v_preview_select_values_sql, '',
    '{"table.exec.resource.default-parallelism":"1"}', 1,
    '调试预览示例 1/3 - 纯 INSERT 追加流：持续产生 +I。',
    'learning,preview,select,values', v_channel_id, 'FAILED', v_tenant_id, v_user_id
  WHERE NOT EXISTS (
    SELECT 1 FROM rf_job
    WHERE tenant_id = v_tenant_id AND job_name = 'learning-preview-select-values'
  );

  INSERT INTO rf_job (
    job_name, job_group, job_type, runtime_mode, submit_type, execution_mode,
    cluster_id, status, publish_status, content, args, flink_config, parallelism,
    description, job_tags, alert_channel_id, alert_rule, tenant_id, created_by
  )
  SELECT
    'learning-preview-select-bounded', 'learning/preview', 'SQL', 'STREAMING', 'SQL_GATEWAY', 'standalone',
    v_cluster_id, 'CREATED', 'PUBLISHED', v_preview_select_bounded_sql, '',
    '{"table.exec.resource.default-parallelism":"1"}', 1,
    '调试预览示例 2/3 - 修改事件：聚合计数持续产生 -U/+U。',
    'learning,preview,select,datagen,bounded', v_channel_id, 'FAILED', v_tenant_id, v_user_id
  WHERE NOT EXISTS (
    SELECT 1 FROM rf_job
    WHERE tenant_id = v_tenant_id AND job_name = 'learning-preview-select-bounded'
  );

  INSERT INTO rf_job (
    job_name, job_group, job_type, runtime_mode, submit_type, execution_mode,
    cluster_id, status, publish_status, content, args, flink_config, parallelism,
    description, job_tags, alert_channel_id, alert_rule, tenant_id, created_by
  )
  SELECT
    'learning-preview-insert-mapping', 'learning/preview', 'SQL', 'STREAMING', 'SQL_GATEWAY', 'standalone',
    v_cluster_id, 'CREATED', 'PUBLISHED', v_preview_insert_sql, '',
    '{"table.exec.resource.default-parallelism":"1"}', 1,
    '调试预览示例 3/3 - 删除事件：INSERT Top-N 产生 -D 并替换为 Preview Sink。',
    'learning,preview,insert,mapping', v_channel_id, 'FAILED', v_tenant_id, v_user_id
  WHERE NOT EXISTS (
    SELECT 1 FROM rf_job
    WHERE tenant_id = v_tenant_id AND job_name = 'learning-preview-insert-mapping'
  );

  INSERT INTO rf_job (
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
    '{"table.exec.resource.default-parallelism":"1"}',
    1,
    '学习示例 - Paimon 快速上手：创建订单表并写入少量数据。',
    'learning,paimon,batch,quickstart',
    v_channel_id,
    'FAILED',
    v_tenant_id,
    v_user_id
  WHERE NOT EXISTS (
    SELECT 1
    FROM rf_job
    WHERE tenant_id = v_tenant_id
      AND job_name = 'learning-paimon-quickstart'
  );

  INSERT INTO rf_job (
    job_name, job_group, job_type, runtime_mode, submit_type, execution_mode,
    cluster_id, status, publish_status, content, args, flink_config, parallelism,
    dependency_refs, description, job_tags, alert_channel_id, alert_rule, tenant_id, created_by
  )
  SELECT
    'learning-flink-udf-preview', 'learning/flink-udf', 'SQL', 'BATCH', 'SQL_GATEWAY', 'standalone',
    v_cluster_id, 'CREATED', 'PUBLISHED', v_udf_preview_sql, '',
    '{"table.exec.resource.default-parallelism":"1"}', 1,
    v_udf_jar_resource_id::text,
    '已绑定 Learning UDF JAR。先查看 SQL 中的函数注册语句，再运行示例；自定义 UDF 先发布并在 SQL 作业配置中添加 JAR 依赖，然后注册和调用函数。',
    'learning,flink,udf,preview', v_channel_id, 'FAILED', v_tenant_id, v_user_id
  WHERE NOT EXISTS (
    SELECT 1 FROM rf_job
    WHERE tenant_id = v_tenant_id AND job_name = 'learning-flink-udf-preview'
  );

  INSERT INTO rf_job (
    job_name, job_group, job_type, runtime_mode, submit_type, execution_mode,
    cluster_id, status, publish_status, content, args, flink_config, parallelism,
    dependency_refs, description, job_tags, alert_channel_id, alert_rule, tenant_id, created_by
  )
  SELECT
    'learning-flink-udf-write', 'learning/flink-udf', 'SQL', 'BATCH', 'SQL_GATEWAY', 'standalone',
    v_cluster_id, 'CREATED', 'PUBLISHED', v_udf_job_sql, '',
    '{"table.exec.resource.default-parallelism":"1"}', 1,
    v_udf_jar_resource_id::text,
    '已绑定 Learning UDF JAR；通过 SQL Gateway 注册并调用函数，将处理结果写入 Paimon 表 learning.udf_demo_results。',
    'learning,flink,udf,paimon,batch', v_channel_id, 'FAILED', v_tenant_id, v_user_id
  WHERE NOT EXISTS (
    SELECT 1 FROM rf_job
    WHERE tenant_id = v_tenant_id AND job_name = 'learning-flink-udf-write'
  );

  INSERT INTO rf_job (
    job_name, job_group, job_type, cluster_id, status, publish_status,
    content, main_class, udf_function_name, description,
    job_tags, tenant_id, created_by
  )
  SELECT
    'learning-text-transform-udf', 'learning/flink-udf', 'FLINK_UDF', v_cluster_id,
    'CREATED', 'UNPUBLISHED', v_udf_source_code,
    'com.rayflow.learning.udf.TextTransformFunction', 'learning_text_transform',
    'Learning 示例 - 一个 Java ScalarFunction 提供 UPPER、LOWER、TRIM、NORMALIZE 四种字符串处理方式。',
    'learning,flink,udf,java', v_tenant_id, v_user_id
  WHERE NOT EXISTS (
    SELECT 1 FROM rf_job
    WHERE tenant_id = v_tenant_id AND job_name = 'learning-text-transform-udf'
  );

  UPDATE rf_job
  SET job_type = 'FLINK_UDF',
      cluster_id = v_cluster_id,
      content = v_udf_source_code,
      main_class = 'com.rayflow.learning.udf.TextTransformFunction',
      udf_function_name = 'learning_text_transform',
      description = 'Learning 示例 - 一个 Java ScalarFunction 提供 UPPER、LOWER、TRIM、NORMALIZE 四种字符串处理方式。',
      alert_channel_id = NULL,
      alert_rule = 'FAILED',
      publish_status = 'UNPUBLISHED',
      updated_at = CURRENT_TIMESTAMP
  WHERE tenant_id = v_tenant_id
    AND job_name = 'learning-text-transform-udf'
    AND publish_status = 'UNPUBLISHED';

  INSERT INTO rf_job (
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
    '{"table.exec.resource.default-parallelism":"1"}',
    1,
    '学习示例 - Paimon 覆盖写入：使用 INSERT OVERWRITE 重算每日汇总。',
    'learning,paimon,batch,overwrite',
    v_channel_id,
    'FAILED',
    v_tenant_id,
    v_user_id
  WHERE NOT EXISTS (
    SELECT 1
    FROM rf_job
    WHERE tenant_id = v_tenant_id
      AND job_name = 'learning-paimon-insert-overwrite'
  );

  INSERT INTO rf_job (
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
    '{"table.exec.resource.default-parallelism":"1"}',
    1,
    '学习示例 - Paimon 维护：清理 quickstart_orders 表目录下的孤儿文件。',
    'learning,paimon,batch,maintenance',
    v_channel_id,
    'FAILED',
    v_tenant_id,
    v_user_id
  WHERE NOT EXISTS (
    SELECT 1
    FROM rf_job
    WHERE tenant_id = v_tenant_id
      AND job_name = 'learning-paimon-remove-orphan-files'
  );

  INSERT INTO rf_job (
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
    '{}',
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
    FROM rf_job
    WHERE tenant_id = v_tenant_id
      AND job_name = 'learning-flink-word-count-jar'
  );

  INSERT INTO rf_job (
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
    '{"table.exec.resource.default-parallelism":"1"}',
    1,
    '学习示例 - ODS：写入 Paimon 原始订单事件表。',
    'learning,paimon,batch,ods',
    v_channel_id,
    'FAILED',
    v_tenant_id,
    v_user_id
  WHERE NOT EXISTS (
    SELECT 1
    FROM rf_job
    WHERE tenant_id = v_tenant_id
      AND job_name = 'learning-ods-order-events'
  );

  SELECT id INTO v_ods_job_id
  FROM rf_job
  WHERE tenant_id = v_tenant_id
    AND job_name = 'learning-ods-order-events'
    AND deleted = 0
  ORDER BY id
  LIMIT 1;

  INSERT INTO rf_job (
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
    '{"table.exec.resource.default-parallelism":"1"}',
    1,
    '学习示例 - DWD：过滤有效支付订单，形成清洗事实表。',
    'learning,paimon,batch,dwd',
    v_channel_id,
    'FAILED',
    v_tenant_id,
    v_user_id
  WHERE NOT EXISTS (
    SELECT 1
    FROM rf_job
    WHERE tenant_id = v_tenant_id
      AND job_name = 'learning-dwd-paid-orders'
  );

  SELECT id INTO v_dwd_job_id
  FROM rf_job
  WHERE tenant_id = v_tenant_id
    AND job_name = 'learning-dwd-paid-orders'
    AND deleted = 0
  ORDER BY id
  LIMIT 1;

  INSERT INTO rf_job (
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
    '{"table.exec.resource.default-parallelism":"1"}',
    1,
    '学习示例 - DWS：按日期汇总订单数、买家数和销售额。',
    'learning,paimon,batch,dws',
    v_channel_id,
    'FAILED',
    v_tenant_id,
    v_user_id
  WHERE NOT EXISTS (
    SELECT 1
    FROM rf_job
    WHERE tenant_id = v_tenant_id
      AND job_name = 'learning-dws-daily-sales'
  );

  SELECT id INTO v_dws_job_id
  FROM rf_job
  WHERE tenant_id = v_tenant_id
    AND job_name = 'learning-dws-daily-sales'
    AND deleted = 0
  ORDER BY id
  LIMIT 1;

  INSERT INTO rf_job_version (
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
  FROM rf_job j
  WHERE j.tenant_id = v_tenant_id
    AND j.job_name IN (
      'learning-paimon-quickstart',
      'learning-http-post-to-paimon',
      'learning-http-get-to-paimon',
      'learning-preview-select-values',
      'learning-preview-select-bounded',
      'learning-preview-insert-mapping',
      'learning-paimon-insert-overwrite',
      'learning-paimon-remove-orphan-files',
      'learning-flink-word-count-jar',
      'learning-ods-order-events',
      'learning-dwd-paid-orders',
      'learning-dws-daily-sales'
    )
    AND NOT EXISTS (
      SELECT 1
      FROM rf_job_version v
      WHERE v.job_id = j.id
        AND v.version_no = 1
        AND v.tenant_id = v_tenant_id
        AND v.deleted = 0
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
      failure_strategy, concurrent_policy, alert_channel_id, alert_rule, tenant_id, created_by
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
      'FAILED,CANCELED,TRIGGER_FAILED',
      v_tenant_id,
      v_user_id
    )
    RETURNING id INTO v_workflow_id;
    v_seed_workflow_definition := TRUE;
  END IF;

  IF v_seed_workflow_definition THEN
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
      workflow_id, node_key, job_id, job_name, job_type, max_retries,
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
            'alertRule', 'FAILED,CANCELED,TRIGGER_FAILED',
            'nodeCount', 3,
            'latestVersion', 'V1',
            'latestExecutionStatus', NULL
          ),
          'nodes', jsonb_build_array(
            jsonb_build_object(
              'nodeKey', 'ods_order_events',
              'jobId', v_ods_job_id,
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
              'jobId', v_dwd_job_id,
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
              'jobId', v_dws_job_id,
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
  END IF;

  -- Two published stream jobs demonstrate sequential scheduling progression.
  SELECT id INTO v_stream_job1_id
  FROM rf_job
  WHERE tenant_id = v_tenant_id
    AND job_name = 'learning-preview-select-values'
    AND deleted = 0
  ORDER BY id
  LIMIT 1;

  SELECT id INTO v_stream_job2_id
  FROM rf_job
  WHERE tenant_id = v_tenant_id
    AND job_name = 'learning-preview-insert-mapping'
    AND deleted = 0
  ORDER BY id
  LIMIT 1;

  SELECT id INTO v_stream_workflow_id
  FROM rf_scheduler_workflow
  WHERE tenant_id = v_tenant_id
    AND workflow_name = 'learning-stream-sequential'
    AND deleted = 0
  LIMIT 1;

  IF v_stream_workflow_id IS NULL THEN
    INSERT INTO rf_scheduler_workflow (
      workflow_name, description, cron, period, timezone, status, execution_mode,
      failure_strategy, concurrent_policy, alert_channel_id, alert_rule, tenant_id, created_by
    )
    VALUES (
      'learning-stream-sequential',
      '学习示例：按依赖顺序提交两个 Flink 流作业，验证前一节点提交成功后再启动后一节点。作业使用 DataGen -> Blackhole，不写入 Paimon；流作业会持续运行，节点成功表示已成功提交。',
      NULL,
      '手动触发',
      v_timezone,
      'PAUSED',
      'TOPOLOGY',
      'BLOCK_ALL',
      'SERIAL_RUNS',
      v_channel_id,
      'FAILED,CANCELED,TRIGGER_FAILED',
      v_tenant_id,
      v_user_id
    )
    RETURNING id INTO v_stream_workflow_id;

    INSERT INTO rf_scheduler_workflow_node (
      workflow_id, node_key, job_id, job_name, job_type, max_retries,
      retry_interval, timeout_minutes, on_timeout, execution_enabled, position_x, position_y, tenant_id
    )
    VALUES
      (v_stream_workflow_id, 'append_stream', v_stream_job1_id, 'learning-preview-select-values', 'SQL', 0, 60, 0, 'ALARM_ONLY', TRUE, 120, 120, v_tenant_id),
      (v_stream_workflow_id, 'changelog_stream', v_stream_job2_id, 'learning-preview-insert-mapping', 'SQL', 0, 60, 0, 'ALARM_ONLY', TRUE, 500, 120, v_tenant_id);

    INSERT INTO rf_scheduler_workflow_edge (
      workflow_id, from_node_key, to_node_key, strategy, tenant_id
    )
    VALUES
      (v_stream_workflow_id, 'append_stream', 'changelog_stream', 'WAIT_SUCCESS', v_tenant_id);

    INSERT INTO rf_scheduler_workflow_version (
      workflow_id, version_no, version_name, snapshot_json, remark, tenant_id, created_by
    )
    VALUES (
      v_stream_workflow_id,
      1,
      'V1',
      jsonb_build_object(
        'workflow', jsonb_build_object(
          'id', v_stream_workflow_id,
          'workflowName', 'learning-stream-sequential',
          'description', '学习示例：按依赖顺序提交两个 Flink 流作业，验证前一节点提交成功后再启动后一节点。作业使用 DataGen -> Blackhole，不写入 Paimon；流作业会持续运行，节点成功表示已成功提交。',
          'cron', NULL,
          'period', '手动触发',
          'timezone', v_timezone,
          'status', 'PAUSED',
          'executionMode', 'TOPOLOGY',
          'failureStrategy', 'BLOCK_ALL',
          'concurrentPolicy', 'SERIAL_RUNS',
          'alertChannelId', v_channel_id,
          'alertRule', 'FAILED,CANCELED,TRIGGER_FAILED',
          'nodeCount', 2,
          'latestVersion', 'V1',
          'latestExecutionStatus', NULL
        ),
        'nodes', jsonb_build_array(
          jsonb_build_object(
            'nodeKey', 'append_stream',
            'jobId', v_stream_job1_id,
            'jobName', 'learning-preview-select-values',
            'jobType', 'SQL',
            'maxRetries', 0,
            'retryInterval', 60,
            'timeoutMinutes', 0,
            'onTimeout', 'ALARM_ONLY',
            'executionEnabled', TRUE,
            'positionX', 120,
            'positionY', 120
          ),
          jsonb_build_object(
            'nodeKey', 'changelog_stream',
            'jobId', v_stream_job2_id,
            'jobName', 'learning-preview-insert-mapping',
            'jobType', 'SQL',
            'maxRetries', 0,
            'retryInterval', 60,
            'timeoutMinutes', 0,
            'onTimeout', 'ALARM_ONLY',
            'executionEnabled', TRUE,
            'positionX', 500,
            'positionY', 120
          )
        ),
        'edges', jsonb_build_array(
          jsonb_build_object(
            'fromNodeKey', 'append_stream',
            'toNodeKey', 'changelog_stream',
            'strategy', 'WAIT_SUCCESS'
          )
        ),
        'variables', jsonb_build_array()
      )::text,
      '系统初始化双流串行调度学习工作流',
      v_tenant_id,
      v_user_id
    );
  END IF;

  SELECT id INTO v_shell_job_id
  FROM rf_job
  WHERE tenant_id = v_tenant_id
    AND job_name = 'learning-remote-shell'
    AND job_type = 'SHELL'
    AND deleted = 0
  LIMIT 1;

  IF v_shell_job_id IS NULL THEN
    INSERT INTO rf_job (
      job_name, job_group, job_type, runtime_mode, submit_type, execution_mode,
      cluster_id, server_connection_id, status, publish_status, content,
      shell_working_directory, description, job_tags, tenant_id, created_by
    )
    VALUES (
      'learning-remote-shell', 'learning/shell', 'SHELL', NULL, 'SSH', 'remote-shell',
      NULL, v_learning_server_id, 'CREATED',
      CASE WHEN v_learning_server_id IS NULL THEN 'UNPUBLISHED' ELSE 'PUBLISHED' END,
      E'#!/usr/bin/env bash\nset -euo pipefail\n\necho "${greeting:-hello from RayFlow}"\nprintf "host: "; hostname\nprintf "time: "; date -Is\nprintf "kernel: "; uname -sr\necho "disk usage:"\ndf -h .',
      NULL, '学习示例：通过 SSH 在目标服务器执行只读巡检脚本。请先绑定服务器并发布版本。',
      'learning,shell,readonly', v_tenant_id, v_user_id
    )
    RETURNING id INTO v_shell_job_id;
  END IF;

  UPDATE rf_job
  SET submit_type = 'SSH',
      parallelism = NULL,
      description = '学习示例：通过 SSH 在内置 worker 执行只读巡检脚本，可直接运行或加入任务调度。',
      updated_at = CURRENT_TIMESTAMP
  WHERE id = v_shell_job_id;

  UPDATE rf_job_version
  SET snapshot_json = jsonb_set(snapshot_json::jsonb, '{submitType}', '"SSH"'::jsonb)::text,
      updated_at = CURRENT_TIMESTAMP
  WHERE job_id = v_shell_job_id
    AND tenant_id = v_tenant_id
    AND deleted = 0
    AND snapshot_json::jsonb ->> 'submitType' = 'SCHEDULER';

  IF v_learning_server_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM rf_job_version
    WHERE job_id = v_shell_job_id AND tenant_id = v_tenant_id AND deleted = 0
  ) THEN
    UPDATE rf_job
    SET server_connection_id = v_learning_server_id,
        publish_status = 'PUBLISHED',
        updated_at = CURRENT_TIMESTAMP
    WHERE id = v_shell_job_id;

    INSERT INTO rf_job_version (
      job_id, version_no, version_name, snapshot_json, remark, tenant_id, created_by
    )
    SELECT
      id, 1, 'V1',
      jsonb_build_object(
        'id', id,
        'jobName', job_name,
        'jobGroup', job_group,
        'jobType', job_type,
        'submitType', submit_type,
        'executionMode', execution_mode,
        'serverConnectionId', server_connection_id,
        'status', status,
        'publishStatus', 'PUBLISHED',
        'content', content,
        'shellWorkingDirectory', shell_working_directory,
        'description', description,
        'jobTags', job_tags,
        'createdBy', created_by,
        'createdAt', created_at,
        'updatedAt', updated_at
      )::text,
      '系统初始化远程 Shell 学习版本', tenant_id, created_by
    FROM rf_job
    WHERE id = v_shell_job_id;
  END IF;

  SELECT id INTO v_shell_workflow_id
  FROM rf_scheduler_workflow
  WHERE tenant_id = v_tenant_id
    AND workflow_name = 'learning-remote-shell'
    AND deleted = 0
  LIMIT 1;

  IF v_shell_workflow_id IS NULL THEN
    INSERT INTO rf_scheduler_workflow (
      workflow_name, description, cron, period, timezone, status, execution_mode,
      failure_strategy, concurrent_policy, alert_channel_id, alert_rule, tenant_id, created_by
    )
    VALUES (
      'learning-remote-shell',
      '学习示例：通过 SSH 在服务器执行只读 Shell 脚本。请先在开发运维绑定服务器并发布 Shell 作业，再保存并发布工作流。',
      NULL,
      '手动触发',
      v_timezone,
      'PAUSED',
      'TOPOLOGY',
      'BLOCK_ALL',
      'SERIAL_RUNS',
      v_channel_id,
      'FAILED,CANCELED,TRIGGER_FAILED',
      v_tenant_id,
      v_user_id
    )
    RETURNING id INTO v_shell_workflow_id;

    INSERT INTO rf_scheduler_workflow_node (
      workflow_id, node_key, node_type, job_id, server_connection_id,
      shell_script, shell_working_directory, job_name, job_type, max_retries,
      retry_interval, timeout_minutes, on_timeout, execution_enabled,
      position_x, position_y, tenant_id
    )
    VALUES (
      v_shell_workflow_id,
      'inspect_remote_server',
      'SHELL',
      v_shell_job_id,
      v_learning_server_id,
      E'#!/usr/bin/env bash\nset -euo pipefail\n\necho "${greeting:-hello from RayFlow}"\nprintf "host: "; hostname\nprintf "time: "; date -Is\nprintf "kernel: "; uname -sr\necho "disk usage:"\ndf -h .',
      NULL,
      'learning-remote-shell',
      'SHELL',
      0,
      60,
      5,
      'KILL_AND_ALARM',
      v_learning_server_id IS NOT NULL,
      120,
      160,
      v_tenant_id
    );

    INSERT INTO rf_scheduler_workflow_variable (
      workflow_id, variable_key, variable_value, tenant_id
    )
    VALUES (v_shell_workflow_id, 'greeting', 'hello from RayFlow', v_tenant_id);
  END IF;

  UPDATE rf_scheduler_workflow_node
  SET job_id = v_shell_job_id,
      server_connection_id = v_learning_server_id,
      execution_enabled = v_learning_server_id IS NOT NULL,
      job_name = 'learning-remote-shell',
      updated_at = CURRENT_TIMESTAMP
  WHERE workflow_id = v_shell_workflow_id
    AND node_key = 'inspect_remote_server'
    AND deleted = 0;

  IF v_learning_server_id IS NOT NULL THEN
    INSERT INTO rf_scheduler_workflow_version (
      workflow_id, version_no, version_name, snapshot_json, remark, tenant_id, created_by
    )
    SELECT
      v_shell_workflow_id,
      1,
      'V1',
      jsonb_build_object(
        'workflow', jsonb_build_object(
          'id', v_shell_workflow_id,
          'workflowName', 'learning-remote-shell',
          'description', '学习示例：通过 SSH 在 worker 执行只读巡检脚本。',
          'cron', NULL,
          'period', '手动触发',
          'timezone', v_timezone,
          'status', 'PAUSED',
          'executionMode', 'TOPOLOGY',
          'failureStrategy', 'BLOCK_ALL',
          'concurrentPolicy', 'SERIAL_RUNS',
          'alertChannelId', v_channel_id,
          'alertRule', 'FAILED,CANCELED,TRIGGER_FAILED',
          'nodeCount', 1,
          'latestVersion', 'V1'
        ),
        'nodes', jsonb_build_array(jsonb_build_object(
          'nodeKey', 'inspect_remote_server',
          'nodeType', 'SHELL',
          'jobId', v_shell_job_id,
          'serverConnectionId', v_learning_server_id,
          'shellScript', E'#!/usr/bin/env bash\nset -euo pipefail\n\necho "${greeting:-hello from RayFlow}"\nprintf "host: "; hostname\nprintf "time: "; date -Is\nprintf "kernel: "; uname -sr\necho "disk usage:"\ndf -h .',
          'jobName', 'learning-remote-shell',
          'jobType', 'SHELL',
          'maxRetries', 0,
          'retryInterval', 60,
          'timeoutMinutes', 5,
          'onTimeout', 'KILL_AND_ALARM',
          'executionEnabled', TRUE,
          'positionX', 120,
          'positionY', 160
        )),
        'edges', jsonb_build_array(),
        'variables', jsonb_build_array(jsonb_build_object(
          'variableKey', 'greeting',
          'variableValue', 'hello from RayFlow'
        ))
      )::text,
      '系统初始化远程 Shell 学习编排版本',
      v_tenant_id,
      v_user_id
    WHERE NOT EXISTS (
      SELECT 1 FROM rf_scheduler_workflow_version
      WHERE workflow_id = v_shell_workflow_id
        AND tenant_id = v_tenant_id
        AND deleted = 0
    );

  END IF;
END $$;
