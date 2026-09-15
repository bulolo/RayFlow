-- ==============================================================================
-- RayFlow 1.3.4 changes
-- 约束:
--   1. 当前版本发布前的结构变更统一追加到此文件
--   2. 版本发布后禁止回写、重命名或删除此文件
-- ==============================================================================

ALTER TABLE rf_flink_cluster ADD COLUMN IF NOT EXISTS max_task_managers INTEGER;
COMMENT ON COLUMN rf_flink_cluster.max_task_managers IS 'K8s Session 最大 TM 数量；NULL 不限制，乘以每 TM Slots 得到总 Slots 上限';

ALTER TABLE rf_flink_cluster
    ADD COLUMN IF NOT EXISTS gateway_auto_start BOOLEAN NOT NULL DEFAULT TRUE;

COMMENT ON COLUMN rf_flink_cluster.gateway_auto_start IS '随 K8s Session 启动 SQL Gateway；不影响独立启停';

ALTER TABLE rf_flink_cluster
    ADD COLUMN IF NOT EXISTS gateway_cpu_request DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS gateway_cpu_limit DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS gateway_memory_request_mi_b INTEGER,
    ADD COLUMN IF NOT EXISTS gateway_memory_limit_mi_b INTEGER,
    ADD COLUMN IF NOT EXISTS gateway_heap_mi_b INTEGER;
