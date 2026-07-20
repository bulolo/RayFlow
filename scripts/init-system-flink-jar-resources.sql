\set ON_ERROR_STOP on

INSERT INTO rf_flink_jar_resource (
  resource_name, resource_version, compatible_flink_version, storage_uri,
  status, load_target, plugin_directory, resource_scope, tenant_id
)
VALUES
  ('paimon-flink', :'paimon_version', :'flink_line', 's3://' || :'artifact_bucket' || '/flink-jars/system/paimon-flink-' || :'flink_line' || '-' || :'paimon_version' || '.jar', 'ACTIVE', 'FLINK_LIB', NULL, 'PLATFORM', NULL),
  ('paimon-s3', :'paimon_version', :'flink_line', 's3://' || :'artifact_bucket' || '/flink-jars/system/paimon-s3-' || :'paimon_version' || '.jar', 'ACTIVE', 'FLINK_LIB', NULL, 'PLATFORM', NULL),
  ('paimon-flink-action', :'paimon_version', :'flink_line', 's3://' || :'artifact_bucket' || '/flink-jars/system/paimon-flink-action-' || :'paimon_version' || '.jar', 'ACTIVE', 'USER_LIB', NULL, 'PLATFORM', NULL),
  ('paimon-flink-cdc', :'paimon_version', :'flink_line', 's3://' || :'artifact_bucket' || '/flink-jars/system/paimon-flink-cdc-' || :'paimon_version' || '.jar', 'ACTIVE', 'FLINK_LIB', NULL, 'PLATFORM', NULL),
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

DO $$
DECLARE
  invalid_action TEXT;
BEGIN
  SELECT SPLIT_PART(REGEXP_REPLACE(BTRIM(args), '\s+', ' ', 'g'), ' ', 1)
  INTO invalid_action
  FROM rf_flink_job
  WHERE deleted = 0
    AND job_type = 'JAR'
    AND BTRIM(main_class) = 'org.apache.paimon.flink.action.FlinkActions'
    AND SPLIT_PART(REGEXP_REPLACE(BTRIM(args), '\s+', ' ', 'g'), ' ', 1) ~ '^(mysql|mongodb|postgres|kafka)_sync_'
    AND SPLIT_PART(REGEXP_REPLACE(BTRIM(args), '\s+', ' ', 'g'), ' ', 1) NOT IN (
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
    MAX(id) FILTER (WHERE resource_name = 'paimon-s3' AND resource_version = :'paimon_version') AS paimon_s3_id,
    MAX(id) FILTER (WHERE resource_name = 'flink-shaded-hadoop-2-uber' AND resource_version = :'flink_hadoop_version') AS hadoop_id,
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
          resources.paimon_s3_id::text,
          resources.hadoop_id::text,
          CASE WHEN SPLIT_PART(REGEXP_REPLACE(BTRIM(job.args), '\s+', ' ', 'g'), ' ', 1) IN (
            'mysql_sync_database', 'mysql_sync_table',
            'mongodb_sync_database', 'mongodb_sync_table',
            'postgres_sync_table',
            'kafka_sync_database', 'kafka_sync_table'
          ) THEN resources.paimon_cdc_id::text END,
          CASE
            WHEN SPLIT_PART(REGEXP_REPLACE(BTRIM(job.args), '\s+', ' ', 'g'), ' ', 1) IN ('mysql_sync_database', 'mysql_sync_table') THEN resources.mysql_cdc_id::text
            WHEN SPLIT_PART(REGEXP_REPLACE(BTRIM(job.args), '\s+', ' ', 'g'), ' ', 1) = 'postgres_sync_table' THEN resources.postgres_cdc_id::text
            WHEN SPLIT_PART(REGEXP_REPLACE(BTRIM(job.args), '\s+', ' ', 'g'), ' ', 1) IN ('mongodb_sync_database', 'mongodb_sync_table') THEN resources.mongodb_cdc_id::text
            WHEN SPLIT_PART(REGEXP_REPLACE(BTRIM(job.args), '\s+', ' ', 'g'), ' ', 1) IN ('kafka_sync_database', 'kafka_sync_table') THEN resources.kafka_connector_id::text
          END,
          CASE WHEN SPLIT_PART(REGEXP_REPLACE(BTRIM(job.args), '\s+', ' ', 'g'), ' ', 1) IN ('mysql_sync_database', 'mysql_sync_table') THEN resources.mysql_driver_id::text END
        ), ',')) WITH ORDINALITY AS dependency(item, position)
        WHERE item <> resources.action_id::text
        GROUP BY item
      ) deduplicated
    ),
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
  AND resources.paimon_s3_id IS NOT NULL
  AND resources.hadoop_id IS NOT NULL
  AND resources.paimon_cdc_id IS NOT NULL;
