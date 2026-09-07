#!/usr/bin/env node

import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export function encryptSecret(plaintext, encryptionKey) {
  if (!plaintext) throw new Error('Secret plaintext must not be empty.');
  if (!encryptionKey) throw new Error('Encryption key must not be empty.');

  const key = createHash('sha256').update(encryptionKey, 'utf8').digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const payload = Buffer.concat([iv, ciphertext, cipher.getAuthTag()]);
  return `enc:v1:${payload.toString('base64url')}`;
}

async function main() {
  const encryptionKey = process.env.RAYFLOW_SECRET_ENCRYPTION_KEY || process.env.RAYFLOW_JWT_SECRET;
  if (!encryptionKey) throw new Error('RAYFLOW_SECRET_ENCRYPTION_KEY or RAYFLOW_JWT_SECRET must be configured.');
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  process.stdout.write(encryptSecret(Buffer.concat(chunks).toString('utf8'), encryptionKey));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  });
}
