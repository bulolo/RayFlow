-- Kubernetes Session / Application runtime defaults.
ALTER TABLE rf_flink_cluster ADD COLUMN IF NOT EXISTS flink_config TEXT;
COMMENT ON COLUMN rf_flink_cluster.flink_config IS 'Kubernetes 运行时默认 Flink 配置 JSON';
