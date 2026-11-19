-- ==============================================================================
-- RayFlow 1.5.9 changes
-- 约束:
--   1. 当前版本发布前的结构变更统一追加到此文件
--   2. 版本发布后禁止回写、重命名或删除此文件
-- ==============================================================================

-- TODO: add migration SQL here
ALTER TABLE rf_tenant
    ADD COLUMN IF NOT EXISTS block_flink_sql_drop_table BOOLEAN NOT NULL DEFAULT FALSE;
