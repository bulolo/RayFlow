ALTER TABLE rf_flink_cluster
    ADD COLUMN IF NOT EXISTS jar_baseline VARCHAR(32) NOT NULL DEFAULT 'UNKNOWN';

UPDATE rf_flink_cluster
SET jar_baseline = 'RAYFLOW_MANAGED'
WHERE cluster_scope = 'PLATFORM'
  AND cluster_type = 'standalone'
  AND deleted = 0;
