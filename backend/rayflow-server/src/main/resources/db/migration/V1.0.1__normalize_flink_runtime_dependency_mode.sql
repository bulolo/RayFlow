UPDATE rf_flink_cluster
SET jar_baseline = 'UNKNOWN'
WHERE jar_baseline = 'RAYFLOW_MANAGED';
