UPDATE rf_flink_cluster
SET
  cluster_type = 'standalone',
  address = 'http://192.168.103.230:8081',
  status = 'RUNNING',
  flink_version = '1.18.1',
  description = '测试 Flink Cluster',
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE cluster_name = 'flink-dev';

INSERT INTO rf_flink_cluster (
  cluster_name,
  cluster_type,
  address,
  status,
  flink_version,
  description
)
SELECT
  'flink-dev',
  'standalone',
  'http://192.168.103.230:8081',
  'RUNNING',
  '1.18.1',
  '测试 Flink Cluster'
WHERE NOT EXISTS (
  SELECT 1
  FROM rf_flink_cluster
  WHERE cluster_name = 'flink-dev'
);
