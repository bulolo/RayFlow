#!/usr/bin/env node
// Integration test against a disposable database, never the application's database.
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const container = 'rayflow_postgres_dev';
const database = `rayflow_setup_default_test_${process.pid}`;
const docker = (args, input) => execFileSync('docker', ['exec', '-i', container, ...args], {
  input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
});
const sql = (input) => docker(['psql', '-Xq', '-v', 'ON_ERROR_STOP=1', '-U', 'rayflow', '-d', database,
  '-v', 'flink_version=2.2.1', '-v', 'k8s_image=flink:2.2.1', '-v', 'registry_url=registry.test',
  '-v', 'registry_namespace=test', '-v', 'registry_username=test', '-v', 'registry_password=test-only'], input);
const setup = () => sql(readFileSync(resolve(root, 'scripts/setup-default.sql'), 'utf8'));
const fixtures = mkdtempSync(resolve(tmpdir(), 'rayflow-setup-test-'));
writeFileSync(resolve(fixtures, 'test.env'), 'RAYFLOW_SECRET_ENCRYPTION_KEY=setup-test-only\n');
writeFileSync(resolve(fixtures, 'kubeconfig'), 'apiVersion: v1\nclusters: []\n');
const configureCredentials = () => sql(execFileSync(process.execPath, [resolve(root, 'scripts/render_kubeconfig_sql.mjs')], {
  encoding: 'utf8', env: { ...process.env,
    RAYFLOW_ENV_FILE: resolve(fixtures, 'test.env'),
    DEV_TEST_KUBECONFIG_PATH: resolve(fixtures, 'kubeconfig'),
    RAYFLOW_SECRET_ENCRYPTION_KEY: 'setup-test-only',
    RAYFLOW_TARGET_TENANT_SLUG: 'default',
    RAYFLOW_TARGET_RUNTIME_NAMES: 'k8s,k8s-session',
    RAYFLOW_PRESERVE_RUNTIME_KUBECONFIG: 'true',
  },
}));
let created = false;
try {
  docker(['createdb', '-U', 'rayflow', database]);
  created = true;
  // Copy only the migrated schema; no application rows or credentials enter the test DB.
  sql(docker(['pg_dump', '--schema-only', '--no-owner', '--no-privileges', '-U', 'rayflow', 'rayflow']));
  // Apply the current unpublished migration only to this disposable test database.
  sql(readFileSync(resolve(root, 'backend/rayflow-server/src/main/resources/db/migration/V1.3.4__changes.sql'), 'utf8'));
  sql(`INSERT INTO rf_tenant (tenant_name, tenant_slug) VALUES ('default', 'default');
    INSERT INTO rf_user (username, password) VALUES ('admin@rayflow.cn', 'test-only');`);
  setup();
  configureCredentials();
  sql(`DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM rf_flink_cluster WHERE cluster_name='k8s'
      AND deployment_mode='application' AND default_job_manager_cpu=1 AND default_task_manager_cpu=1
      AND default_job_manager_memory='1024Mi' AND default_task_manager_memory='1024Mi'
      AND pod_template NOT LIKE '%flink-extra-jars-pvc%' AND kube_config_ref LIKE 'enc:v1:%') THEN
      RAISE EXCEPTION 'Application defaults incorrect'; END IF;
    IF NOT EXISTS (SELECT 1 FROM rf_flink_cluster WHERE cluster_name='k8s-session'
      AND deployment_mode='session' AND status='STOPPED' AND address IS NULL
      AND default_job_manager_cpu=1 AND default_task_manager_cpu=8
      AND default_job_manager_cpu=2 AND default_job_manager_memory='4Gi' AND default_task_manager_memory='12Gi' AND default_task_slots=4
      AND jar_baseline='RUNTIME_MANAGED' AND gateway_auto_start=TRUE
      AND gateway_cpu_request=1 AND gateway_cpu_limit=2
      AND max_task_managers=3
      AND max_task_managers * default_task_slots=12
      AND max_task_managers * default_task_manager_cpu=24
      AND pod_template LIKE '%kubernetes.io/hostname: k8s-worker8%'
      AND pod_template LIKE '%value: "k8s-session"%' AND pod_template LIKE '%effect: "NoSchedule"%'
      AND pod_template NOT LIKE '%dwd:%' AND pod_template NOT LIKE '%value: "dev"%'
      AND gateway_memory_request_mi_b=2048 AND gateway_memory_limit_mi_b=2048 AND gateway_heap_mi_b=1024
      AND pod_template LIKE '%mountPath: /opt/flink/lib/rayflow%'
      AND pod_template LIKE '%readOnly: true%' AND pod_template LIKE '%claimName: flink-extra-jars-pvc%'
      AND kube_config_ref LIKE 'enc:v1:%') THEN
      RAISE EXCEPTION 'Session defaults incorrect'; END IF;
    IF NOT EXISTS (SELECT 1 FROM rf_job j JOIN rf_flink_cluster c ON c.id=j.cluster_id
      WHERE j.job_name='k8s-sql-batch-demo' AND j.execution_mode='k8s-session'
      AND j.submit_type='SQL_GATEWAY' AND j.flink_config='{}' AND j.job_manager_cpu IS NULL
      AND c.cluster_name='k8s-session') THEN RAISE EXCEPTION 'Batch binding incorrect'; END IF;
    IF NOT EXISTS (SELECT 1 FROM rf_job WHERE job_name='k8s-sql-stream-demo'
      AND execution_mode='k8s-application') THEN RAISE EXCEPTION 'Streaming mode changed'; END IF;
  END $$;
  UPDATE rf_flink_cluster SET status='RUNNING', default_job_manager_cpu=2,
    pod_template='preserve-app-template', kube_config_ref='preserve-app-credential' WHERE cluster_name='k8s';
  UPDATE rf_flink_cluster SET status='RUNNING', address='http://preserve:8081',
    gateway_auto_start=FALSE, gateway_cpu_request=0.1, max_task_managers=2, pod_template='preserve-session-template',
    kube_config_ref='preserve-credential', default_task_manager_cpu=0.75 WHERE cluster_name='k8s-session';
  UPDATE rf_job SET status='FINISHED', publish_status='PUBLISHED' WHERE job_name='k8s-sql-batch-demo';`);
  setup();
  configureCredentials();
  sql(`DO $$ BEGIN
    IF (SELECT count(*) FROM rf_flink_cluster WHERE cluster_name='k8s-session') <> 1 THEN
      RAISE EXCEPTION 'Duplicate Session'; END IF;
    IF NOT EXISTS (SELECT 1 FROM rf_flink_cluster WHERE cluster_name='k8s-session'
      AND status='RUNNING' AND address='http://preserve:8081' AND default_task_manager_cpu=0.75
      AND kube_config_ref='preserve-credential') THEN RAISE EXCEPTION 'Existing Session overwritten'; END IF;
    IF NOT EXISTS (SELECT 1 FROM rf_flink_cluster WHERE cluster_name='k8s-session'
      AND gateway_auto_start=FALSE AND gateway_cpu_request=0.1 AND max_task_managers=2 AND pod_template='preserve-session-template') THEN
      RAISE EXCEPTION 'Session Gateway/template overwritten'; END IF;
    IF NOT EXISTS (SELECT 1 FROM rf_flink_cluster WHERE cluster_name='k8s'
      AND status='RUNNING' AND default_job_manager_cpu=2 AND pod_template='preserve-app-template'
      AND kube_config_ref='preserve-app-credential') THEN RAISE EXCEPTION 'Existing Application overwritten'; END IF;
    IF NOT EXISTS (SELECT 1 FROM rf_job WHERE job_name='k8s-sql-batch-demo'
      AND status='FINISHED' AND publish_status='PUBLISHED') THEN RAISE EXCEPTION 'Finished demo reset'; END IF;
  END $$;
  UPDATE rf_job SET execution_mode='k8s-application',submit_type='K8S_APPLICATION',status='RUNNING',
    cluster_id=(SELECT id FROM rf_flink_cluster WHERE cluster_name='k8s') WHERE job_name='k8s-sql-batch-demo';`);
  setup();
  sql(`DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM rf_job WHERE job_name='k8s-sql-batch-demo'
      AND execution_mode='k8s-application' AND status='RUNNING') THEN RAISE EXCEPTION 'Active job rewritten'; END IF;
  END $$;
  UPDATE rf_job SET status='FINISHED' WHERE job_name='k8s-sql-batch-demo';`);
  setup();
  sql(`DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM rf_job WHERE job_name='k8s-sql-batch-demo'
      AND execution_mode='k8s-session' AND submit_type='SQL_GATEWAY' AND publish_status='UNPUBLISHED') THEN
      RAISE EXCEPTION 'Legacy idle demo not migrated'; END IF;
  END $$;`);
  sql("UPDATE rf_flink_cluster SET kube_config_ref=NULL WHERE cluster_name='k8s-session';");
  configureCredentials();
  sql(`DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM rf_flink_cluster WHERE cluster_name='k8s-session'
      AND kube_config_ref IS NOT NULL) THEN RAISE EXCEPTION 'Running Session fallback credentials overwritten'; END IF;
  END $$;`);
  // Missing schema must fail before any seed writes; only this disposable DB is changed.
  sql('ALTER TABLE rf_flink_cluster DROP COLUMN max_task_managers;');
  let missingSchemaRejected = false;
  try { setup(); } catch (error) {
    missingSchemaRejected = error.stderr?.toString().includes('数据库缺少 max_task_managers 字段');
  }
  if (!missingSchemaRejected) throw new Error('Missing migration not rejected with actionable message');
  console.log('PASS: fresh setup, repeat setup, active runtime/job preservation, idle legacy migration, credential protection, missing migration guard');
} catch (error) {
  console.error(error.stderr?.toString() || error.message);
  process.exitCode = 1;
} finally {
  if (created) docker(['dropdb', '-U', 'rayflow', database]);
  rmSync(fixtures, { recursive: true });
}
