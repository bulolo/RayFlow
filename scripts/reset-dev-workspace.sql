-- ==============================================================================
-- RayFlow 开发工作空间重置脚本
-- 仅清理 tenant_slug = 'dev' 下的本地开发数据，不影响默认工作空间学习演示。
-- ==============================================================================

\set ON_ERROR_STOP on

WITH dev_tenant AS (
  SELECT id
  FROM rf_tenant
  WHERE tenant_slug = 'dev'
    AND deleted = 0
),
dev_jobs AS (
  SELECT id
  FROM rf_flink_job
  WHERE tenant_id IN (SELECT id FROM dev_tenant)
)
DELETE FROM rf_flink_job_execution
WHERE job_id IN (SELECT id FROM dev_jobs);

WITH dev_tenant AS (
  SELECT id
  FROM rf_tenant
  WHERE tenant_slug = 'dev'
    AND deleted = 0
),
dev_jobs AS (
  SELECT id
  FROM rf_flink_job
  WHERE tenant_id IN (SELECT id FROM dev_tenant)
)
DELETE FROM rf_flink_job_version
WHERE job_id IN (SELECT id FROM dev_jobs);

WITH dev_tenant AS (
  SELECT id
  FROM rf_tenant
  WHERE tenant_slug = 'dev'
    AND deleted = 0
)
DELETE FROM rf_flink_job
WHERE tenant_id IN (SELECT id FROM dev_tenant);

WITH dev_tenant AS (
  SELECT id
  FROM rf_tenant
  WHERE tenant_slug = 'dev'
    AND deleted = 0
)
DELETE FROM rf_variable
WHERE tenant_id IN (SELECT id FROM dev_tenant)
  AND variable_name <> 'rayflow-paimon-catalog';

WITH dev_tenant AS (
  SELECT id
  FROM rf_tenant
  WHERE tenant_slug = 'dev'
    AND deleted = 0
)
DELETE FROM rf_paimon_catalog
WHERE tenant_id IN (SELECT id FROM dev_tenant)
  AND catalog_name = 'paimon';

WITH dev_tenant AS (
  SELECT id
  FROM rf_tenant
  WHERE tenant_slug = 'dev'
    AND deleted = 0
)
UPDATE rf_flink_cluster
SET
  deleted = 1,
  updated_at = CURRENT_TIMESTAMP
WHERE cluster_scope = 'TENANT'
  AND tenant_id IN (SELECT id FROM dev_tenant)
  AND cluster_name IN ('standalone', 'k8s');
