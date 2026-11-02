-- ==============================================================================
-- RayFlow 1.5.2 changes
-- 约束:
--   1. 当前版本发布前的结构变更统一追加到此文件
--   2. 版本发布后禁止回写、重命名或删除此文件
-- ==============================================================================

-- permission:grant was previously exposed in the role catalog but not enforced.
-- Clear stale assignments before enabling its dedicated role-permission behavior.
DELETE FROM rf_workspace_role_permission
WHERE permission_key = 'permission:grant';
