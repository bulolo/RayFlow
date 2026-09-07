#!/usr/bin/env node

import { spawnSync } from 'node:child_process';

function required(value, name) {
  const normalized = String(value ?? '').trim();
  if (!normalized) throw new Error(`StarRocks ${name} is not configured.`);
  return normalized;
}

function sqlLiteral(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function decodeMysqlBatch(value) {
  return value.replace(/\\(.)/gs, (match, escaped) => {
    const replacements = {
      0: '\0',
      b: '\b',
      n: '\n',
      r: '\r',
      t: '\t',
      Z: '\x1a',
      '\\': '\\',
    };
    return Object.hasOwn(replacements, escaped) ? replacements[escaped] : match;
  });
}

const host = required(process.env.STARROCKS_HOST, 'host');
const port = required(process.env.STARROCKS_PORT, 'port');
const username = required(process.env.STARROCKS_USERNAME, 'username');
const password = required(process.env.STARROCKS_PASSWORD, 'password');
const catalog = required(process.env.STARROCKS_CATALOG || 'default_catalog', 'catalog');
const database = required(process.env.STARROCKS_DATABASE || 'scm', 'database');
if (!/^[A-Za-z0-9_]+$/.test(catalog) || !/^[A-Za-z0-9_]+$/.test(database)) {
  throw new Error('StarRocks catalog and database may contain only letters, numbers, and underscores.');
}

function runMysql(sql, description) {
  const result = spawnSync(process.env.MYSQL_BIN || 'mysql', [
    '--batch',
    '-h', host,
    '-P', port,
    '-u', username,
    '-e', sql,
  ], {
    encoding: 'utf8',
    env: { ...process.env, MYSQL_PWD: password },
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Failed to read ${description} from ${catalog}.${database}.`);
  return result.stdout;
}

function starRocksIdentifier(value) {
  return `\`${String(value).replaceAll('`', '``')}\``;
}

const materializedViewOutput = runMysql(
  `SET CATALOG ${catalog}; SHOW MATERIALIZED VIEWS FROM ${database}`,
  'materialized views',
);

const lines = materializedViewOutput.split(/\r?\n/).filter(Boolean);
const headers = (lines[0] || '').split('\t');
const nameIndex = headers.indexOf('name');
const textIndex = headers.indexOf('text');
const activeIndex = headers.indexOf('is_active');
const inactiveReasonIndex = headers.indexOf('inactive_reason');
if (nameIndex < 0 || textIndex < 0 || activeIndex < 0 || inactiveReasonIndex < 0) {
  throw new Error('Unexpected SHOW MATERIALIZED VIEWS result.');
}

const materializedViewJobs = lines.slice(1).map((line) => {
  const fields = line.split('\t');
  return {
    name: decodeMysqlBatch(fields[nameIndex]),
    sql: decodeMysqlBatch(fields[textIndex]),
    objectType: 'MATERIALIZED_VIEW',
    active: decodeMysqlBatch(fields[activeIndex]).toLowerCase() === 'true',
    inactiveReason: decodeMysqlBatch(fields[inactiveReasonIndex] || ''),
  };
}).filter((job) => job.name && job.sql);

const tableOutput = runMysql(
  `SET CATALOG ${catalog}; SHOW FULL TABLES FROM ${database}`,
  'tables',
);
const tableLines = tableOutput.split(/\r?\n/).filter(Boolean);
const tableNames = tableLines.slice(1)
  .map((line) => line.split('\t'))
  .filter((fields) => fields[1] === 'BASE TABLE')
  .map((fields) => decodeMysqlBatch(fields[0]));
const tableJobs = tableNames.map((name) => {
  const createOutput = runMysql(
    `SET CATALOG ${catalog}; SHOW CREATE TABLE ${starRocksIdentifier(database)}.${starRocksIdentifier(name)}`,
    `table ${name}`,
  );
  const createLines = createOutput.split(/\r?\n/).filter(Boolean);
  const fields = createLines[1]?.split('\t') || [];
  return {
    name,
    sql: fields.length > 1 ? decodeMysqlBatch(fields[1]) : '',
    objectType: 'TABLE',
    active: true,
    inactiveReason: '',
  };
}).filter((job) => job.sql);

const jobs = [...tableJobs, ...materializedViewJobs]
  .sort((left, right) => left.name.localeCompare(right.name))
  .map((job, index) => ({ ...job, sortOrder: (index + 1) * 10 }));

if (jobs.length === 0) {
  process.stdout.write(`-- No deployable objects found in ${catalog}.${database}.\n`);
  process.exit(0);
}

const jobValues = jobs.map((job) => `(
  ${sqlLiteral(job.name)},
  ${sqlLiteral(job.objectType === 'TABLE' ? 'table' : 'materialized-view')},
  ${job.sortOrder},
  ${sqlLiteral(job.objectType)},
  ${sqlLiteral(database)},
  ${sqlLiteral(job.sql)},
  'ACTIVE',
  ${sqlLiteral(`从 ${catalog}.${database} 恢复`)},
  :dev_tenant_id
)`).join(',\n');

const objectValues = jobs.map((job) => `(
  ${sqlLiteral(job.name)},
  ${sqlLiteral(job.active ? 'DEPLOYED' : 'FAILED')},
  ${job.active ? 'NULL' : sqlLiteral(job.inactiveReason || 'Materialized view is inactive')}
)`).join(',\n');

process.stdout.write(`\\set ON_ERROR_STOP on
BEGIN;

SELECT id AS dev_tenant_id
FROM rf_tenant
WHERE tenant_slug = 'dev'
  AND deleted = 0
LIMIT 1
\\gset

-- Restore StarRocks deployment jobs from ${catalog}.${database}.
INSERT INTO rf_starrocks_deployment_job (
  job_name, group_name, sort_order, object_type, database_name,
  sql_content, status, description, tenant_id
)
VALUES
${jobValues}
ON CONFLICT (tenant_id, job_name) WHERE deleted = 0 DO UPDATE
SET
  group_name = EXCLUDED.group_name,
  sort_order = EXCLUDED.sort_order,
  object_type = EXCLUDED.object_type,
  database_name = EXCLUDED.database_name,
  sql_content = EXCLUDED.sql_content,
  status = EXCLUDED.status,
  description = EXCLUDED.description,
  updated_at = CURRENT_TIMESTAMP;

INSERT INTO rf_starrocks_deployment_record (
  job_id, connection_id, object_name, deployment_status,
  last_error, deployed_at, checked_at, tenant_id
)
SELECT
  job.id,
  connection.id,
  source.object_name,
  source.deployment_status,
  source.last_error,
  CASE WHEN source.deployment_status = 'DEPLOYED' THEN CURRENT_TIMESTAMP ELSE NULL END,
  CURRENT_TIMESTAMP,
  :dev_tenant_id
FROM (VALUES
${objectValues}
) AS source(object_name, deployment_status, last_error)
JOIN rf_starrocks_deployment_job job
  ON job.tenant_id = :dev_tenant_id
 AND job.job_name = source.object_name
 AND job.deleted = 0
JOIN rf_starrocks_connection connection
  ON connection.tenant_id = :dev_tenant_id
 AND connection.connection_name = 'starrocks'
 AND connection.deleted = 0
ON CONFLICT (tenant_id, job_id, connection_id) WHERE deleted = 0 DO UPDATE
SET
  object_name = EXCLUDED.object_name,
  deployment_status = EXCLUDED.deployment_status,
  last_error = EXCLUDED.last_error,
  deployed_at = EXCLUDED.deployed_at,
  checked_at = EXCLUDED.checked_at,
  updated_at = CURRENT_TIMESTAMP;

COMMIT;
`);
