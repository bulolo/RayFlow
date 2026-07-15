UPDATE rf_flink_jar_resource
SET load_target = 'FLINK_LIB',
    updated_at = CURRENT_TIMESTAMP
WHERE resource_name = 'paimon-flink-cdc'
  AND resource_scope = 'PLATFORM'
  AND deleted = 0;
