-- ==============================================================================
-- RayFlow 测试工作空间重置脚本
-- 仅清理 tenant_slug = 'test' 下的本地测试数据，不影响默认工作空间学习演示。
-- ==============================================================================

\set ON_ERROR_STOP on

WITH test_tenant AS (
  SELECT id
  FROM rf_tenant
  WHERE tenant_slug = 'test'
    AND deleted = 0
),
test_jobs AS (
  SELECT id
  FROM rf_flink_job
  WHERE tenant_id IN (SELECT id FROM test_tenant)
)
DELETE FROM rf_flink_job_execution
WHERE job_id IN (SELECT id FROM test_jobs);

WITH test_tenant AS (
  SELECT id
  FROM rf_tenant
  WHERE tenant_slug = 'test'
    AND deleted = 0
),
test_jobs AS (
  SELECT id
  FROM rf_flink_job
  WHERE tenant_id IN (SELECT id FROM test_tenant)
)
DELETE FROM rf_flink_job_version
WHERE job_id IN (SELECT id FROM test_jobs);

WITH test_tenant AS (
  SELECT id
  FROM rf_tenant
  WHERE tenant_slug = 'test'
    AND deleted = 0
)
DELETE FROM rf_flink_job
WHERE tenant_id IN (SELECT id FROM test_tenant);

WITH test_tenant AS (
  SELECT id
  FROM rf_tenant
  WHERE tenant_slug = 'test'
    AND deleted = 0
)
DELETE FROM rf_variable
WHERE tenant_id IN (SELECT id FROM test_tenant)
  AND variable_name <> 'rayflow-paimon-catalog';

WITH test_tenant AS (
  SELECT id
  FROM rf_tenant
  WHERE tenant_slug = 'test'
    AND deleted = 0
)
UPDATE rf_flink_cluster
SET
  deleted = 1,
  updated_at = CURRENT_TIMESTAMP
WHERE cluster_scope = 'TENANT'
  AND tenant_id IN (SELECT id FROM test_tenant)
  AND cluster_name IN ('standalone-dev', 'project1-flink2.2.1', 'k8s-app-dev');
