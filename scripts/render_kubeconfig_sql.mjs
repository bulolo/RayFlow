#!/usr/bin/env node

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encryptSecret } from './encrypt_secret.mjs';
import { readEnv } from './read_env.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function required(value, name) {
  const normalized = String(value ?? '').trim();
  if (!normalized) throw new Error(`${name} is not configured.`);
  return normalized;
}

function sqlLiteral(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

const rayflowEnvPath = process.env.RAYFLOW_ENV_FILE || resolve(root, 'backend', '.env');
const rayflow = readEnv(rayflowEnvPath);
const kubeconfigPath = resolve(required(process.env.DEV_TEST_KUBECONFIG_PATH, 'Development kubeconfig path'));
const targetTenantSlug = required(process.env.RAYFLOW_TARGET_TENANT_SLUG || 'dev', 'Target tenant slug');
const targetRuntimeNames = required(process.env.RAYFLOW_TARGET_RUNTIME_NAMES || 'k8s,k8s-cdc', 'Target runtime names')
  .split(',')
  .map((name) => name.trim())
  .filter(Boolean);
if (!targetRuntimeNames.length) throw new Error('At least one target runtime name is required.');
const kubeconfig = readFileSync(kubeconfigPath, 'utf8');
if (!kubeconfig.includes('apiVersion:') || !kubeconfig.includes('clusters:')) {
  throw new Error(`Development kubeconfig is invalid: ${kubeconfigPath}`);
}

const encryptionKey = process.env.RAYFLOW_SECRET_ENCRYPTION_KEY
  || rayflow.RAYFLOW_SECRET_ENCRYPTION_KEY
  || process.env.RAYFLOW_JWT_SECRET
  || rayflow.RAYFLOW_JWT_SECRET;
const encryptedKubeconfig = encryptSecret(kubeconfig, required(encryptionKey, 'RayFlow encryption key'));

process.stdout.write(`\\set ON_ERROR_STOP on
UPDATE rf_flink_cluster runtime
SET
  kube_config_ref = ${sqlLiteral(encryptedKubeconfig)},
  updated_at = CURRENT_TIMESTAMP
FROM rf_tenant tenant
WHERE runtime.tenant_id = tenant.id
  AND tenant.tenant_slug = ${sqlLiteral(targetTenantSlug)}
  AND tenant.deleted = 0
  AND runtime.cluster_name IN (${targetRuntimeNames.map(sqlLiteral).join(', ')})
  AND runtime.deleted = 0
  ${process.env.RAYFLOW_PRESERVE_RUNTIME_KUBECONFIG === 'true' ? 'AND runtime.kube_config_ref IS NULL' : ''}
  -- Do not redirect an existing shared Session to another Kubernetes cluster.
  AND (runtime.deployment_mode <> 'session'
    OR (runtime.status = 'STOPPED' AND runtime.kube_config_ref IS NULL));
`);
