-- ==============================================================================
-- RayFlow 1.4.5 changes
-- 约束:
--   1. 当前版本发布前的结构变更统一追加到此文件
--   2. 版本发布后禁止回写、重命名或删除此文件
-- ==============================================================================

ALTER TABLE rf_flink_cluster
    ADD COLUMN IF NOT EXISTS pending_restart BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE rf_flink_cluster
    ADD COLUMN IF NOT EXISTS pending_restart_namespace_name VARCHAR(128),
    ADD COLUMN IF NOT EXISTS pending_restart_kube_config_ref TEXT;
