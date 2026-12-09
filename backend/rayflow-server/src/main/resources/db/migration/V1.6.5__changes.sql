-- ==============================================================================
-- RayFlow 1.6.5 changes
-- 约束:
--   1. 当前版本发布前的结构变更统一追加到此文件
--   2. 版本发布后禁止回写、重命名或删除此文件
-- ==============================================================================

-- Migrate the legacy StarRocks SQL job permission key to the database SQL key.
-- Keep a role's direct DB SQL grant when both legacy and current keys exist.
DELETE FROM rf_workspace_role_permission legacy
USING rf_workspace_role_permission current_grant
WHERE legacy.tenant_id = current_grant.tenant_id
  AND legacy.role_id = current_grant.role_id
  AND starts_with(legacy.permission_key, 'starrocks-sql-job:')
  AND current_grant.permission_key = 'db-sql-job:' || split_part(legacy.permission_key, ':', 2);

UPDATE rf_workspace_role_permission
SET permission_key = 'db-sql-job:' || split_part(permission_key, ':', 2)
WHERE starts_with(permission_key, 'starrocks-sql-job:');

-- Preserve the query access granted to standard roles that already had StarRocks query access.
INSERT INTO rf_workspace_role_permission (tenant_id, role_id, permission_key)
SELECT role.tenant_id, role.id, 'data-source:query'
FROM rf_workspace_role role
JOIN rf_workspace_role_permission permission
    ON permission.tenant_id = role.tenant_id
    AND permission.role_id = role.id
    AND permission.permission_key = 'data-source:read'
WHERE role.system_key IN ('DEVOPS', 'READ_ONLY') AND role.deleted = 0
  AND EXISTS (
      SELECT 1 FROM rf_workspace_role_permission query_grant
      WHERE query_grant.tenant_id = role.tenant_id
        AND query_grant.role_id = role.id
        AND query_grant.permission_key = 'starrocks:query'
  )
ON CONFLICT DO NOTHING;
