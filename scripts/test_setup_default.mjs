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
  },
}));
let created = false;
try {
  docker(['createdb', '-U', 'rayflow', database]);
  created = true;
  // Copy only the migrated schema; no application rows or credentials enter the test DB.
  sql(docker(['pg_dump', '--schema-only', '--no-owner', '--no-privileges', '-U', 'rayflow', 'rayflow']));
  sql(`INSERT INTO rf_tenant (tenant_name, tenant_slug) VALUES ('default', 'default');
    INSERT INTO rf_user (username, password) VALUES ('admin@rayflow.cn', 'test-only');`);
  setup();
  configureCredentials();
  sql(`DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM rf_flink_cluster WHERE cluster_name='k8s-session'
      AND deployment_mode='session' AND status='STOPPED' AND address IS NULL
      AND default_job_manager_cpu=0.5 AND default_task_manager_cpu=0.5
      AND default_job_manager_memory='1024Mi' AND default_task_slots=1
      AND kube_config_ref LIKE 'enc:v1:%') THEN
      RAISE EXCEPTION 'Session defaults incorrect'; END IF;
    IF NOT EXISTS (SELECT 1 FROM rf_job j JOIN rf_flink_cluster c ON c.id=j.cluster_id
      WHERE j.job_name='k8s-sql-batch-demo' AND j.execution_mode='k8s-session'
      AND j.submit_type='REST' AND j.flink_config='{}' AND j.job_manager_cpu IS NULL
      AND c.cluster_name='k8s-session') THEN RAISE EXCEPTION 'Batch binding incorrect'; END IF;
    IF NOT EXISTS (SELECT 1 FROM rf_job WHERE job_name='k8s-sql-stream-demo'
      AND execution_mode='k8s-application') THEN RAISE EXCEPTION 'Streaming mode changed'; END IF;
  END $$;
  UPDATE rf_flink_cluster SET status='RUNNING', address='http://preserve:8081',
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
      AND execution_mode='k8s-session' AND submit_type='REST' AND publish_status='UNPUBLISHED') THEN
      RAISE EXCEPTION 'Legacy idle demo not migrated'; END IF;
  END $$;`);
  sql("UPDATE rf_flink_cluster SET kube_config_ref=NULL WHERE cluster_name='k8s-session';");
  configureCredentials();
  sql(`DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM rf_flink_cluster WHERE cluster_name='k8s-session'
      AND kube_config_ref IS NOT NULL) THEN RAISE EXCEPTION 'Running Session fallback credentials overwritten'; END IF;
  END $$;`);
  console.log('PASS: fresh setup, repeat setup, active runtime/job preservation, idle legacy migration, credential initialization/protection');
} catch (error) {
  console.error(error.stderr?.toString() || error.message);
  process.exitCode = 1;
} finally {
  if (created) docker(['dropdb', '-U', 'rayflow', database]);
  rmSync(fixtures, { recursive: true });
}
