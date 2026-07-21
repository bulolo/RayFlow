-- Backfill migrated K8s SQL Paimon jobs that missed flink-shaded-hadoop-2-uber.
--
-- This is intentionally scoped to K8S_APPLICATION SQL jobs because those jobs
-- package dependency_refs into the application image. Standalone/SQL Gateway
-- jobs may use runtime-managed dependencies and should not be rewritten here.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM rf_flink_jar_resource
    WHERE deleted = 0
      AND status = 'ACTIVE'
      AND resource_scope = 'PLATFORM'
      AND resource_name = 'flink-shaded-hadoop-2-uber'
  ) THEN
    RAISE EXCEPTION 'Missing active PLATFORM JAR resource: flink-shaded-hadoop-2-uber. Run make init-system-artifacts first.';
  END IF;
END $$;

WITH hadoop AS (
  SELECT id::text AS id
  FROM rf_flink_jar_resource
  WHERE deleted = 0
    AND status = 'ACTIVE'
    AND resource_scope = 'PLATFORM'
    AND resource_name = 'flink-shaded-hadoop-2-uber'
  ORDER BY id DESC
  LIMIT 1
),
targets AS (
  SELECT job.id, hadoop.id AS hadoop_id
  FROM rf_flink_job AS job
  CROSS JOIN hadoop
  WHERE job.deleted = 0
    AND job.job_type = 'SQL'
    AND UPPER(COALESCE(job.submit_type, '')) = 'K8S_APPLICATION'
    AND LOWER(COALESCE(job.content, '')) LIKE '%paimon%'
    AND NOT (',' || COALESCE(job.dependency_refs, '') || ',') LIKE '%,' || hadoop.id || ',%'
)
UPDATE rf_flink_job AS job
SET dependency_refs = CASE
      WHEN COALESCE(BTRIM(job.dependency_refs), '') = '' THEN targets.hadoop_id
      ELSE job.dependency_refs || ',' || targets.hadoop_id
    END,
    publish_status = CASE
      WHEN job.publish_status = 'PUBLISHED' THEN 'OUTDATED'
      ELSE job.publish_status
    END,
    updated_at = CURRENT_TIMESTAMP
FROM targets
WHERE job.id = targets.id;
