-- Ensure the new workspace Admin system role is assigned before removing the legacy role field.
INSERT INTO rf_tenant_user_role (tenant_id, user_id, role_id)
SELECT membership.tenant_id, membership.user_id, role.id
FROM rf_tenant_user membership
JOIN rf_workspace_role role
  ON role.tenant_id = membership.tenant_id
 AND role.system_key = 'ADMIN'
 AND role.deleted = 0
WHERE membership.deleted = 0
  AND membership.tenant_role = 'ADMIN'
  AND NOT EXISTS (
      SELECT 1
      FROM rf_tenant_user_role assignment
      WHERE assignment.tenant_id = membership.tenant_id
        AND assignment.user_id = membership.user_id
  )
ON CONFLICT DO NOTHING;

INSERT INTO rf_workspace_role_permission (tenant_id, role_id, permission_key)
SELECT role.tenant_id, role.id, permission.permission_key
FROM rf_workspace_role role
CROSS JOIN (VALUES
    ('flink-runtime:read'),
    ('paimon:read'),
    ('starrocks:read')
) AS permission(permission_key)
WHERE role.system_key = 'DEVOPS'
  AND role.deleted = 0
ON CONFLICT DO NOTHING;

ALTER TABLE rf_tenant_user DROP COLUMN tenant_role;
