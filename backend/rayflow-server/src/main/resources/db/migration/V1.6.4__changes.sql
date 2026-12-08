ALTER TABLE rf_job_template DROP CONSTRAINT rf_job_template_job_type_check;

UPDATE rf_job_template SET job_type = 'DB_SQL' WHERE job_type = 'STARROCKS_SQL';

ALTER TABLE rf_job_template ADD CONSTRAINT rf_job_template_job_type_check
    CHECK (job_type IN ('SQL', 'SHELL', 'DB_SQL', 'FLINK_UDF'));

UPDATE rf_job SET job_type = 'DB_SQL' WHERE job_type = 'STARROCKS_SQL';
UPDATE rf_job SET execution_mode = 'db-sql' WHERE execution_mode = 'starrocks-sql';

UPDATE rf_scheduler_workflow_node SET node_type = 'DB_SQL' WHERE node_type = 'STARROCKS_SQL';
UPDATE rf_scheduler_workflow_node SET job_type = 'DB_SQL' WHERE job_type = 'STARROCKS_SQL';

DELETE FROM rf_workspace_role_permission legacy
USING rf_workspace_role_permission current_grant
WHERE legacy.tenant_id = current_grant.tenant_id
  AND legacy.role_id = current_grant.role_id
  AND starts_with(legacy.permission_key, 'starrocks-sql-job:')
  AND current_grant.permission_key = 'db-sql-job:' || split_part(legacy.permission_key, ':', 2);

UPDATE rf_workspace_role_permission
SET permission_key = 'db-sql-job:' || split_part(permission_key, ':', 2)
WHERE starts_with(permission_key, 'starrocks-sql-job:');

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
