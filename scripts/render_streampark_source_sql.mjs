#!/usr/bin/env node

import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encryptSecret } from './encrypt_secret.mjs';
import { readEnv } from './read_env.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function sqlLiteral(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function required(value, name) {
  const normalized = String(value ?? '').trim();
  if (!normalized) throw new Error(`StreamPark ${name} is not configured.`);
  return normalized;
}

const rayflowEnvPath = process.env.RAYFLOW_ENV_FILE || resolve(root, 'backend', '.env');
const rayflow = readEnv(rayflowEnvPath);
const encryptionKey = process.env.RAYFLOW_SECRET_ENCRYPTION_KEY
  || rayflow.RAYFLOW_SECRET_ENCRYPTION_KEY
  || process.env.RAYFLOW_JWT_SECRET
  || rayflow.RAYFLOW_JWT_SECRET;
const hostValue = process.env.STREAMPARK_HOST || rayflow.STREAMPARK_HOST;
const portValue = process.env.STREAMPARK_PORT || rayflow.STREAMPARK_PORT;
const databaseValue = process.env.STREAMPARK_DATABASE || rayflow.STREAMPARK_DATABASE;
const usernameValue = process.env.STREAMPARK_USERNAME || rayflow.STREAMPARK_USERNAME;
const passwordValue = process.env.STREAMPARK_PASSWORD || rayflow.STREAMPARK_PASSWORD;
const encryptedPasswordValue = process.env.STREAMPARK_ENCRYPTED_PASSWORD || rayflow.STREAMPARK_ENCRYPTED_PASSWORD;
const configuredValues = [hostValue, databaseValue, usernameValue, passwordValue || encryptedPasswordValue];

if (configuredValues.every((value) => !String(value ?? '').trim())
    && process.env.STREAMPARK_SOURCE_OPTIONAL === '1') {
  process.stderr.write(
    '[WARN] StreamPark source is not configured in backend/.env; skipping database source configuration.\n',
  );
  process.exit(0);
}

const host = required(hostValue, 'host');
if (host.includes('://') || /[/?#]/.test(host)) throw new Error('StreamPark host must contain only a host name or IP address.');
const port = Number(required(portValue, 'port'));
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('StreamPark port must be between 1 and 65535.');
const database = required(databaseValue, 'database');
const username = required(usernameValue, 'username');
const encryptedPassword = encryptedPasswordValue
  ? required(encryptedPasswordValue, 'encrypted password')
  : encryptSecret(required(passwordValue, 'password'), required(encryptionKey, 'encryption key'));
if (!encryptedPassword.startsWith('enc:v1:')) throw new Error('StreamPark encrypted password format is invalid.');

process.stdout.write(`\\set ON_ERROR_STOP on
INSERT INTO rf_streampark_migration_source (
  host, port, database_name, username, encrypted_password, tenant_id
)
SELECT
  ${sqlLiteral(host)},
  ${port},
  ${sqlLiteral(database)},
  ${sqlLiteral(username)},
  ${sqlLiteral(encryptedPassword)},
  tenant.id
FROM rf_tenant tenant
WHERE tenant.tenant_slug = 'dev'
  AND tenant.deleted = 0
ON CONFLICT (tenant_id) WHERE deleted = 0 DO UPDATE
SET
  host = EXCLUDED.host,
  port = EXCLUDED.port,
  database_name = EXCLUDED.database_name,
  username = EXCLUDED.username,
  encrypted_password = EXCLUDED.encrypted_password,
  updated_at = CURRENT_TIMESTAMP;
`);
