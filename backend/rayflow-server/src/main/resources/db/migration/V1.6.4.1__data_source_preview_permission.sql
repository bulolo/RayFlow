INSERT INTO rf_workspace_role_permission (tenant_id, role_id, permission_key)
SELECT role.tenant_id, role.id, 'data-source:query'
FROM rf_workspace_role role
JOIN rf_workspace_role_permission permission
    ON permission.tenant_id = role.tenant_id
    AND permission.role_id = role.id
    AND permission.permission_key = 'data-source:read'
WHERE role.system_key IN ('DEVOPS', 'READ_ONLY') AND role.deleted = 0
ON CONFLICT DO NOTHING;
