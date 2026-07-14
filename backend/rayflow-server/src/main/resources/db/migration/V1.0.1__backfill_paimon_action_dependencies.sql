-- StreamPark CDC JAR jobs migrated before the automatic dependency association
-- was introduced need the built-in Paimon Action resource backfilled once.
WITH paimon_action AS (
    SELECT id
    FROM rf_flink_jar_resource
    WHERE deleted = 0
      AND resource_scope = 'PLATFORM'
      AND resource_name = 'paimon-flink-action'
      AND resource_version = '1.4.2'
      AND status = 'ACTIVE'
    ORDER BY id
    LIMIT 1
)
UPDATE rf_flink_job AS job
SET dependency_refs = CASE
    WHEN NULLIF(BTRIM(job.dependency_refs), '') IS NULL THEN paimon_action.id::text
    ELSE BTRIM(job.dependency_refs) || ',' || paimon_action.id::text
END,
    updated_at = CURRENT_TIMESTAMP
FROM paimon_action
WHERE job.deleted = 0
  AND job.job_type = 'JAR'
  AND LOWER(BTRIM(job.job_group)) = 'cdc'
  AND BTRIM(job.main_class) = 'org.apache.paimon.flink.action.FlinkActions'
  AND (',' || REGEXP_REPLACE(COALESCE(job.dependency_refs, ''), '\s+', '', 'g') || ',')
      NOT LIKE ('%,' || paimon_action.id::text || ',%');
