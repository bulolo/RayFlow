#!/usr/bin/env node

function required(value, name) {
  const normalized = String(value ?? '').trim();
  if (!normalized) throw new Error(`Debezium ${name} is not configured.`);
  return normalized;
}

function sqlLiteral(value) {
  if (value === null || value === undefined) return 'NULL';
  return `'${String(value).replaceAll("'", "''")}'`;
}

function normalizedUrl(value) {
  const url = new URL(required(value, 'Kafka Connect URL'));
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('Debezium Kafka Connect URL must use http or https.');
  }
  return url.toString().replace(/\/$/, '');
}

async function getJson(url, description) {
  let response;
  try {
    response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(Number(process.env.DEBEZIUM_CONNECT_TIMEOUT_MS || 20000)),
    });
  } catch (error) {
    throw new Error(`Failed to read ${description} from Kafka Connect: ${error.message}`);
  }
  if (!response.ok) {
    throw new Error(`Failed to read ${description} from Kafka Connect (HTTP ${response.status}).`);
  }
  try {
    return await response.json();
  } catch {
    throw new Error(`Kafka Connect returned invalid JSON for ${description}.`);
  }
}

function hasExpandedConnector(value) {
  return value && typeof value === 'object'
    && value.info && typeof value.info === 'object'
    && value.info.config && typeof value.info.config === 'object'
    && value.status && typeof value.status === 'object';
}

async function loadConnectors(baseUrl) {
  const expanded = await getJson(`${baseUrl}/connectors?expand=info&expand=status`, 'connectors');
  if (expanded && !Array.isArray(expanded) && typeof expanded === 'object'
      && Object.values(expanded).every(hasExpandedConnector)) {
    return Object.entries(expanded).map(([name, value]) => ({
      name,
      config: value.info.config,
      status: value.status,
    }));
  }

  const names = Array.isArray(expanded)
    ? expanded
    : await getJson(`${baseUrl}/connectors`, 'connector names');
  if (!Array.isArray(names)) {
    throw new Error('Kafka Connect returned an unexpected connectors response.');
  }
  return Promise.all(names.map(async (rawName) => {
    const name = String(rawName);
    const encodedName = encodeURIComponent(name);
    const [config, status] = await Promise.all([
      getJson(`${baseUrl}/connectors/${encodedName}/config`, `connector ${name} config`),
      getJson(`${baseUrl}/connectors/${encodedName}/status`, `connector ${name} status`),
    ]);
    return { name, config, status };
  }));
}

function normalizeConnector(raw) {
  const name = required(raw.name, 'connector name');
  if (name.length > 128) throw new Error(`Debezium connector name exceeds 128 characters: ${name}`);
  if (!raw.config || Array.isArray(raw.config) || typeof raw.config !== 'object') {
    throw new Error(`Debezium connector ${name} has an invalid config.`);
  }

  const config = { ...raw.config };
  delete config.name;
  const connectorClass = required(config['connector.class'], `connector class for ${name}`);
  if (connectorClass.length > 256) {
    throw new Error(`Debezium connector class exceeds 256 characters: ${name}`);
  }

  const connectorState = String(raw.status?.connector?.state || 'UNKNOWN').toUpperCase();
  const tasks = Array.isArray(raw.status?.tasks) ? raw.status.tasks : [];
  const failed = connectorState === 'FAILED'
    || tasks.some((task) => String(task?.state || '').toUpperCase() === 'FAILED');
  const lastError = tasks
    .map((task) => task?.trace)
    .find((trace) => typeof trace === 'string' && trace.trim())
    || raw.status?.connector?.trace
    || null;

  return {
    name,
    connectorClass,
    config: JSON.stringify(config),
    deploymentStatus: failed ? 'FAILED' : 'DEPLOYED',
    remoteState: connectorState,
    lastError,
  };
}

const baseUrl = normalizedUrl(process.env.DEBEZIUM_CONNECT_URL);
const jobs = (await loadConnectors(baseUrl))
  .map(normalizeConnector)
  .sort((left, right) => left.name.localeCompare(right.name));

if (jobs.length === 0) {
  process.stdout.write('-- No connectors found in Kafka Connect.\n');
  process.exit(0);
}

const jobValues = jobs.map((job) => `(
  ${sqlLiteral(job.name)},
  ${sqlLiteral(job.connectorClass)},
  ${sqlLiteral(job.config)},
  'ACTIVE',
  '从 Kafka Connect 恢复',
  :dev_tenant_id
)`).join(',\n');

const deploymentValues = jobs.map((job) => `(
  ${sqlLiteral(job.name)},
  ${sqlLiteral(job.deploymentStatus)},
  ${sqlLiteral(job.remoteState)},
  ${sqlLiteral(job.lastError)}
)`).join(',\n');

const remoteNames = jobs.map((job) => sqlLiteral(job.name)).join(', ');

process.stdout.write(`\\set ON_ERROR_STOP on
BEGIN;

SELECT id AS dev_tenant_id
FROM rf_tenant
WHERE tenant_slug = 'dev'
  AND deleted = 0
LIMIT 1
\\gset

SELECT id AS dev_debezium_connector_id
FROM rf_debezium_connector
WHERE tenant_id = :dev_tenant_id
  AND connector_name = 'debezium connect'
  AND deleted = 0
LIMIT 1
\\gset

-- Restore Debezium CDC jobs from the configured Kafka Connect service.
INSERT INTO rf_debezium_cdc_job (
  job_name, connector_class, config, status, description, tenant_id
)
VALUES
${jobValues}
ON CONFLICT (tenant_id, job_name) WHERE deleted = 0 DO UPDATE
SET
  connector_class = EXCLUDED.connector_class,
  config = EXCLUDED.config,
  status = EXCLUDED.status,
  description = EXCLUDED.description,
  updated_at = CURRENT_TIMESTAMP;

INSERT INTO rf_debezium_cdc_job_deployment (
  job_id, connector_id, remote_name, deployment_status,
  remote_state, last_error, deployed_at, tenant_id
)
SELECT
  job.id,
  :dev_debezium_connector_id,
  source.remote_name,
  source.deployment_status,
  source.remote_state,
  source.last_error,
  CASE WHEN source.deployment_status = 'DEPLOYED' THEN CURRENT_TIMESTAMP ELSE NULL END,
  :dev_tenant_id
FROM (VALUES
${deploymentValues}
) AS source(remote_name, deployment_status, remote_state, last_error)
JOIN rf_debezium_cdc_job job
  ON job.tenant_id = :dev_tenant_id
 AND job.job_name = source.remote_name
 AND job.deleted = 0
ON CONFLICT (tenant_id, job_id, connector_id) WHERE deleted = 0 DO UPDATE
SET
  remote_name = EXCLUDED.remote_name,
  deployment_status = EXCLUDED.deployment_status,
  remote_state = EXCLUDED.remote_state,
  last_error = EXCLUDED.last_error,
  deployed_at = EXCLUDED.deployed_at,
  updated_at = CURRENT_TIMESTAMP;

-- Retire only previously auto-restored jobs that no longer exist remotely.
UPDATE rf_debezium_cdc_job_deployment deployment
SET
  deleted = 1,
  updated_at = CURRENT_TIMESTAMP
FROM rf_debezium_cdc_job job
WHERE deployment.job_id = job.id
  AND deployment.tenant_id = :dev_tenant_id
  AND deployment.connector_id = :dev_debezium_connector_id
  AND deployment.deleted = 0
  AND job.description = '从 Kafka Connect 恢复'
  AND job.job_name NOT IN (${remoteNames});

UPDATE rf_debezium_cdc_job
SET
  deleted = 1,
  updated_at = CURRENT_TIMESTAMP
WHERE tenant_id = :dev_tenant_id
  AND deleted = 0
  AND description = '从 Kafka Connect 恢复'
  AND job_name NOT IN (${remoteNames});

COMMIT;
`);
