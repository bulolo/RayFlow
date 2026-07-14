-- V1.0.1 treated paimon-flink-action as an additional dependency. It is the
-- main program JAR, so remove that historical reference before jobs can be
-- republished with the runtime dependencies registered by init-system-artifacts.
WITH paimon_action AS (
    SELECT id
    FROM rf_flink_jar_resource
    WHERE deleted = 0
      AND resource_scope = 'PLATFORM'
      AND resource_name = 'paimon-flink-action'
), rewritten AS (
    SELECT job.id,
           STRING_AGG(dependency.item, ',' ORDER BY dependency.position)
               FILTER (WHERE paimon_action.id IS NULL) AS dependency_refs
    FROM rf_flink_job AS job
    CROSS JOIN LATERAL UNNEST(STRING_TO_ARRAY(job.dependency_refs, ','))
        WITH ORDINALITY AS dependency(item, position)
    LEFT JOIN paimon_action ON paimon_action.id::text = BTRIM(dependency.item)
    WHERE job.deleted = 0
      AND job.job_type = 'JAR'
      AND BTRIM(job.main_class) = 'org.apache.paimon.flink.action.FlinkActions'
      AND NULLIF(BTRIM(job.dependency_refs), '') IS NOT NULL
    GROUP BY job.id
    HAVING BOOL_OR(paimon_action.id IS NOT NULL)
)
UPDATE rf_flink_job AS job
SET dependency_refs = rewritten.dependency_refs,
    application_image = NULL,
    publish_status = 'UNPUBLISHED',
    updated_at = CURRENT_TIMESTAMP
FROM rewritten
WHERE job.id = rewritten.id;

-- Preserve correct K8s image layout even before the system artifact sync is
-- rerun. The sync command will also enforce these values for current versions.
UPDATE rf_flink_jar_resource
SET load_target = CASE
        WHEN resource_name IN (
            'paimon-flink',
            'flink-sql-connector-mysql-cdc',
            'flink-sql-connector-postgres-cdc',
            'flink-sql-connector-mongodb-cdc',
            'flink-sql-connector-sqlserver-cdc',
            'flink-sql-connector-kafka',
            'mysql-connector-java',
            'flink-shaded-hadoop-2-uber'
        ) THEN 'FLINK_LIB'
        ELSE 'USER_LIB'
    END,
    plugin_directory = NULL,
    updated_at = CURRENT_TIMESTAMP
WHERE deleted = 0
  AND resource_scope = 'PLATFORM'
  AND resource_name IN (
      'paimon-flink',
      'paimon-flink-action',
      'paimon-flink-cdc',
      'flink-sql-connector-mysql-cdc',
      'flink-sql-connector-postgres-cdc',
      'flink-sql-connector-mongodb-cdc',
      'flink-sql-connector-sqlserver-cdc',
      'flink-sql-connector-kafka',
      'mysql-connector-java',
      'flink-shaded-hadoop-2-uber',
      'flink-word-count'
  );
