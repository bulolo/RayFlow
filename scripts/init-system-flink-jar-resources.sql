\set ON_ERROR_STOP on

INSERT INTO rf_flink_jar_resource (
  resource_name, resource_version, compatible_flink_version, storage_uri,
  status, load_target, plugin_directory, resource_scope, tenant_id
)
VALUES
  ('paimon-flink', :'paimon_version', :'flink_line', 's3://' || :'artifact_bucket' || '/flink-jars/system/paimon-flink-' || :'flink_line' || '-' || :'paimon_version' || '.jar', 'ACTIVE', 'FLINK_LIB', NULL, 'PLATFORM', NULL),
  ('paimon-flink-action', :'paimon_version', :'flink_line', 's3://' || :'artifact_bucket' || '/flink-jars/system/paimon-flink-action-' || :'paimon_version' || '.jar', 'ACTIVE', 'USER_LIB', NULL, 'PLATFORM', NULL),
  ('paimon-flink-cdc', :'paimon_version', :'flink_line', 's3://' || :'artifact_bucket' || '/flink-jars/system/paimon-flink-cdc-' || :'paimon_version' || '.jar', 'ACTIVE', 'USER_LIB', NULL, 'PLATFORM', NULL),
  ('flink-sql-connector-mysql-cdc', :'flink_cdc_version', :'flink_line', 's3://' || :'artifact_bucket' || '/flink-jars/system/flink-sql-connector-mysql-cdc-' || :'flink_cdc_version' || '.jar', 'ACTIVE', 'FLINK_LIB', NULL, 'PLATFORM', NULL),
  ('flink-sql-connector-postgres-cdc', :'flink_cdc_version', :'flink_line', 's3://' || :'artifact_bucket' || '/flink-jars/system/flink-sql-connector-postgres-cdc-' || :'flink_cdc_version' || '.jar', 'ACTIVE', 'FLINK_LIB', NULL, 'PLATFORM', NULL),
  ('flink-sql-connector-mongodb-cdc', :'flink_cdc_version', :'flink_line', 's3://' || :'artifact_bucket' || '/flink-jars/system/flink-sql-connector-mongodb-cdc-' || :'flink_cdc_version' || '.jar', 'ACTIVE', 'FLINK_LIB', NULL, 'PLATFORM', NULL),
  ('flink-sql-connector-sqlserver-cdc', :'flink_cdc_version', :'flink_line', 's3://' || :'artifact_bucket' || '/flink-jars/system/flink-sql-connector-sqlserver-cdc-' || :'flink_cdc_version' || '.jar', 'ACTIVE', 'FLINK_LIB', NULL, 'PLATFORM', NULL),
  ('mysql-connector-java', :'mysql_driver_version', :'flink_line', 's3://' || :'artifact_bucket' || '/flink-jars/system/mysql-connector-java-' || :'mysql_driver_version' || '.jar', 'ACTIVE', 'FLINK_LIB', NULL, 'PLATFORM', NULL),
  ('flink-sql-connector-kafka', :'flink_kafka_version', :'flink_line', 's3://' || :'artifact_bucket' || '/flink-jars/system/flink-sql-connector-kafka-' || :'flink_kafka_version' || '.jar', 'ACTIVE', 'FLINK_LIB', NULL, 'PLATFORM', NULL),
  ('flink-shaded-hadoop-2-uber', :'flink_hadoop_version', :'flink_line', 's3://' || :'artifact_bucket' || '/flink-jars/system/flink-shaded-hadoop-2-uber-' || :'flink_hadoop_version' || '.jar', 'ACTIVE', 'FLINK_LIB', NULL, 'PLATFORM', NULL),
  ('flink-word-count', :'flink_version', :'flink_line', 's3://' || :'artifact_bucket' || '/flink-jars/system/flink-word-count-' || :'flink_version' || '.jar', 'ACTIVE', 'USER_LIB', NULL, 'PLATFORM', NULL)
ON CONFLICT (resource_name, resource_version)
  WHERE deleted = 0 AND resource_scope = 'PLATFORM'
DO UPDATE SET
  compatible_flink_version = EXCLUDED.compatible_flink_version,
  storage_uri = EXCLUDED.storage_uri,
  status = EXCLUDED.status,
  load_target = EXCLUDED.load_target,
  plugin_directory = EXCLUDED.plugin_directory,
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0;

-- 将所有作业中的旧 CDC 资源引用原位替换为 Flink 2.2 对应的 3.6 资源，且保持原顺序和去重。
WITH replacements AS (
  SELECT old_resource.id AS old_id, current_resource.id AS new_id
  FROM rf_flink_jar_resource AS old_resource
  JOIN rf_flink_jar_resource AS current_resource
    ON current_resource.resource_name = old_resource.resource_name
   AND current_resource.resource_version = :'flink_cdc_version'
   AND current_resource.deleted = 0
   AND current_resource.resource_scope = 'PLATFORM'
  WHERE old_resource.resource_name IN (
    'flink-sql-connector-mysql-cdc',
    'flink-sql-connector-postgres-cdc',
    'flink-sql-connector-mongodb-cdc',
    'flink-sql-connector-sqlserver-cdc'
  )
    AND old_resource.resource_version = '3.5.0'
    AND old_resource.deleted = 0
    AND old_resource.resource_scope = 'PLATFORM'
), rewritten AS (
  SELECT job.id,
         STRING_AGG(mapped.mapped_id, ',' ORDER BY mapped.first_position) AS dependency_refs
  FROM rf_flink_job AS job
  CROSS JOIN LATERAL (
    SELECT COALESCE(replacement.new_id::text, dependency.item) AS mapped_id,
           MIN(dependency.position) AS first_position
    FROM UNNEST(STRING_TO_ARRAY(job.dependency_refs, ','))
      WITH ORDINALITY AS dependency(item, position)
    LEFT JOIN replacements AS replacement ON replacement.old_id::text = dependency.item
    GROUP BY COALESCE(replacement.new_id::text, dependency.item)
  ) AS mapped
  WHERE job.deleted = 0
    AND NULLIF(BTRIM(job.dependency_refs), '') IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM replacements AS replacement
      WHERE replacement.old_id::text = ANY(STRING_TO_ARRAY(job.dependency_refs, ','))
    )
  GROUP BY job.id
)
UPDATE rf_flink_job AS job
SET dependency_refs = rewritten.dependency_refs,
    application_image = NULL,
    publish_status = 'UNPUBLISHED',
    updated_at = CURRENT_TIMESTAMP
FROM rewritten
WHERE job.id = rewritten.id;

UPDATE rf_flink_jar_resource
SET status = 'INACTIVE', updated_at = CURRENT_TIMESTAMP
WHERE resource_name IN (
    'flink-sql-connector-mysql-cdc',
    'flink-sql-connector-postgres-cdc',
    'flink-sql-connector-mongodb-cdc',
    'flink-sql-connector-sqlserver-cdc'
  )
  AND resource_version = '3.5.0'
  AND resource_scope = 'PLATFORM'
  AND deleted = 0;

-- 当前运行时已统一使用 Flink 的 S3 FileSystem 插件，移除历史 paimon-s3 作业依赖。
WITH obsolete AS (
  SELECT id
  FROM rf_flink_jar_resource
  WHERE resource_name = 'paimon-s3'
    AND resource_scope = 'PLATFORM'
    AND deleted = 0
), rewritten AS (
  SELECT job.id,
         STRING_AGG(dependency.item, ',' ORDER BY dependency.position)
           FILTER (WHERE obsolete.id IS NULL) AS dependency_refs
  FROM rf_flink_job AS job
  CROSS JOIN LATERAL UNNEST(STRING_TO_ARRAY(job.dependency_refs, ','))
    WITH ORDINALITY AS dependency(item, position)
  LEFT JOIN obsolete ON obsolete.id::text = dependency.item
  WHERE job.deleted = 0
    AND NULLIF(BTRIM(job.dependency_refs), '') IS NOT NULL
  GROUP BY job.id
  HAVING BOOL_OR(obsolete.id IS NOT NULL)
)
UPDATE rf_flink_job AS job
SET dependency_refs = rewritten.dependency_refs,
    application_image = NULL,
    publish_status = 'UNPUBLISHED',
    updated_at = CURRENT_TIMESTAMP
FROM rewritten
WHERE job.id = rewritten.id;

UPDATE rf_flink_jar_resource
SET status = 'INACTIVE', updated_at = CURRENT_TIMESTAMP
WHERE resource_name = 'paimon-s3'
  AND resource_scope = 'PLATFORM'
  AND deleted = 0;

DO $$
DECLARE
  invalid_action TEXT;
BEGIN
  SELECT SPLIT_PART(BTRIM(args), ' ', 1)
  INTO invalid_action
  FROM rf_flink_job
  WHERE deleted = 0
    AND job_type = 'JAR'
    AND BTRIM(main_class) = 'org.apache.paimon.flink.action.FlinkActions'
    AND SPLIT_PART(BTRIM(args), ' ', 1) ~ '^(mysql|mongodb|postgres|kafka)_sync_'
    AND SPLIT_PART(BTRIM(args), ' ', 1) NOT IN (
      'mysql_sync_database', 'mysql_sync_table',
      'mongodb_sync_database', 'mongodb_sync_table',
      'postgres_sync_table',
      'kafka_sync_database', 'kafka_sync_table'
    )
  LIMIT 1;
  IF invalid_action IS NOT NULL THEN
    RAISE EXCEPTION 'Unsupported Paimon CDC action: %', invalid_action;
  END IF;
END $$;

-- 修复已迁移的 Paimon CDC Action 作业：Action 是主 JAR，Runtime/CDC/Driver 是附加依赖。
WITH resources AS (
  SELECT
    MAX(id) FILTER (WHERE resource_name = 'paimon-flink-action' AND resource_version = :'paimon_version') AS action_id,
    MAX(storage_uri) FILTER (WHERE resource_name = 'paimon-flink-action' AND resource_version = :'paimon_version') AS action_uri,
    MAX(id) FILTER (WHERE resource_name = 'paimon-flink' AND resource_version = :'paimon_version') AS paimon_id,
    MAX(id) FILTER (WHERE resource_name = 'paimon-flink-cdc' AND resource_version = :'paimon_version') AS paimon_cdc_id,
    MAX(id) FILTER (WHERE resource_name = 'flink-sql-connector-mysql-cdc' AND resource_version = :'flink_cdc_version') AS mysql_cdc_id,
    MAX(id) FILTER (WHERE resource_name = 'mysql-connector-java' AND resource_version = :'mysql_driver_version') AS mysql_driver_id,
    MAX(id) FILTER (WHERE resource_name = 'flink-sql-connector-postgres-cdc' AND resource_version = :'flink_cdc_version') AS postgres_cdc_id,
    MAX(id) FILTER (WHERE resource_name = 'flink-sql-connector-mongodb-cdc' AND resource_version = :'flink_cdc_version') AS mongodb_cdc_id,
    MAX(id) FILTER (WHERE resource_name = 'flink-sql-connector-kafka' AND resource_version = :'flink_kafka_version') AS kafka_connector_id
  FROM rf_flink_jar_resource
  WHERE deleted = 0 AND status = 'ACTIVE' AND resource_scope = 'PLATFORM'
)
UPDATE rf_flink_job AS job
SET jar_uri = resources.action_uri,
    dependency_refs = (
      SELECT STRING_AGG(item, ',' ORDER BY first_position)
      FROM (
        SELECT item, MIN(position) AS first_position
        FROM UNNEST(STRING_TO_ARRAY(CONCAT_WS(',',
          NULLIF(BTRIM(job.dependency_refs), ''),
          resources.paimon_id::text,
          CASE WHEN SPLIT_PART(BTRIM(job.args), ' ', 1) IN (
            'mysql_sync_database', 'mysql_sync_table',
            'mongodb_sync_database', 'mongodb_sync_table',
            'postgres_sync_table',
            'kafka_sync_database', 'kafka_sync_table'
          ) THEN resources.paimon_cdc_id::text END,
          CASE
            WHEN SPLIT_PART(BTRIM(job.args), ' ', 1) IN ('mysql_sync_database', 'mysql_sync_table') THEN resources.mysql_cdc_id::text
            WHEN SPLIT_PART(BTRIM(job.args), ' ', 1) = 'postgres_sync_table' THEN resources.postgres_cdc_id::text
            WHEN SPLIT_PART(BTRIM(job.args), ' ', 1) IN ('mongodb_sync_database', 'mongodb_sync_table') THEN resources.mongodb_cdc_id::text
            WHEN SPLIT_PART(BTRIM(job.args), ' ', 1) IN ('kafka_sync_database', 'kafka_sync_table') THEN resources.kafka_connector_id::text
          END,
          CASE WHEN SPLIT_PART(BTRIM(job.args), ' ', 1) IN ('mysql_sync_database', 'mysql_sync_table') THEN resources.mysql_driver_id::text END
        ), ',')) WITH ORDINALITY AS dependency(item, position)
        WHERE item <> resources.action_id::text
        GROUP BY item
      ) deduplicated
    ),
    args = REPLACE(job.args, 's3://lakedata/paimon', 's3://lakedata/rayflow-paimon'),
    flink_config = CASE
      WHEN job.execution_mode = 'k8s-application' AND NULLIF(BTRIM(job.flink_config), '') IS NOT NULL
        THEN ((job.flink_config::jsonb
          - 'state.checkpoints.dir'
          - 'state.savepoints.dir'
          - 'execution.checkpointing.dir'
          - 'execution.checkpointing.savepoint-dir')::text)
      ELSE job.flink_config
    END,
    application_image = NULL,
    publish_status = 'UNPUBLISHED',
    updated_at = CURRENT_TIMESTAMP
FROM resources
WHERE job.deleted = 0
  AND job.job_type = 'JAR'
  AND BTRIM(job.main_class) = 'org.apache.paimon.flink.action.FlinkActions'
  AND resources.action_uri IS NOT NULL
  AND resources.paimon_id IS NOT NULL
  AND resources.paimon_cdc_id IS NOT NULL;
