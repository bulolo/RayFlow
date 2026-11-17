-- ==============================================================================
-- RayFlow 1.5.8 changes
-- 约束:
--   1. 当前版本发布前的结构变更统一追加到此文件
--   2. 版本发布后禁止回写、重命名或删除此文件
-- ==============================================================================

-- Read-only roles need explicit query grants for the Paimon and StarRocks data browsers.
-- Preserve any other permissions customized on these built-in roles.
INSERT INTO rf_workspace_role_permission (tenant_id, role_id, permission_key)
SELECT role.tenant_id, role.id, query_permission.permission_key
FROM rf_workspace_role role
CROSS JOIN (VALUES ('paimon:query'), ('starrocks:query')) AS query_permission(permission_key)
WHERE role.system_key = 'READ_ONLY'
  AND role.deleted = 0
ON CONFLICT (tenant_id, role_id, permission_key) DO NOTHING;
