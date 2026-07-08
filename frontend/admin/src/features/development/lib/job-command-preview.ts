import type { FlinkJobRequest } from '@/shared/api/generated';

export type FlinkConfigEntry = {
  key: string;
  value: string;
};

export function parseFlinkConfigEntries(rawConfig?: string): { entries: FlinkConfigEntry[]; invalid: boolean } {
  if (!rawConfig?.trim()) return { entries: [], invalid: false };
  try {
    const parsed = JSON.parse(rawConfig);
    if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') {
      return { entries: [], invalid: true };
    }
    return {
      entries: Object.entries(parsed).map(([key, value]) => ({ key, value: String(value ?? '') })),
      invalid: false,
    };
  } catch {
    return { entries: [], invalid: true };
  }
}

export function stringifyFlinkConfigEntries(entries: FlinkConfigEntry[]) {
  const config = entries.reduce<Record<string, string>>((result, entry) => {
    const key = entry.key.trim();
    if (key) {
      result[key] = entry.value;
    }
    return result;
  }, {});
  return JSON.stringify(config, null, 2);
}

export function jobArgsPlaceholder(jobType?: string) {
  if (jobType === 'JAR') {
    return '--input s3://rayflow-lake/demo/input --output s3://rayflow-lake/demo/output --mode batch';
  }
  return '';
}

function shellQuote(value: string) {
  if (!value) return "''";
  if (/^[A-Za-z0-9_./:@%+=,-]+$/.test(value)) return value;
  return `'${value.replaceAll("'", "'\"'\"'")}'`;
}

function commandLine(parts: string[]) {
  return parts.filter(Boolean).join(' \\\n  ');
}

function normalizedJobName(name?: string) {
  return (name || 'rayflow-job').trim().replaceAll(/\s+/g, '-').toLowerCase();
}

export function parseFlinkConfigObject(rawConfig?: string): { config: Record<string, string>; invalid: boolean } {
  if (!rawConfig?.trim()) return { config: {}, invalid: false };
  try {
    const parsed = JSON.parse(rawConfig);
    if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') return { config: {}, invalid: true };
    return {
      config: Object.fromEntries(Object.entries(parsed).map(([key, value]) => [key, String(value ?? '')])),
      invalid: false,
    };
  } catch {
    return { config: {}, invalid: true };
  }
}

export function buildFlinkRunCommand(draft: FlinkJobRequest, dependencyUris: string[], flinkConfig: Record<string, string>) {
  const parts = ['flink run'];
  Object.entries(flinkConfig).forEach(([key, value]) => {
    parts.push(`-D${key}=${shellQuote(value)}`);
  });
  dependencyUris.forEach((uri) => {
    parts.push(`-C ${shellQuote(uri)}`);
  });
  if (draft.parallelism) {
    parts.push(`-p ${draft.parallelism}`);
  }
  if (draft.savepointPath?.trim()) {
    parts.push(`-s ${shellQuote(draft.savepointPath.trim())}`);
  }

  if (draft.jobType === 'JAR') {
    if (draft.mainClass?.trim()) {
      parts.push(`-c ${shellQuote(draft.mainClass.trim())}`);
    }
    parts.push(shellQuote(draft.jarUri?.trim() || '<job-jar-uri>'));
    if (draft.args?.trim()) {
      parts.push(draft.args.trim());
    }
    return commandLine(parts);
  }

  parts.push('-c com.rayflow.flink.sql.runner.RayFlowSqlRunner');
  parts.push('/opt/rayflow/lib/rayflow-flink-sql-runner.jar');
  parts.push(`--job-name ${shellQuote(draft.jobName || 'rayflow-sql-job')}`);
  parts.push(`--sql-file ${shellQuote(`/tmp/rayflow/jobs/${normalizedJobName(draft.jobName)}.sql`)}`);
  return commandLine(parts);
}

export function buildSqlGatewayCommand(draft: FlinkJobRequest) {
  const statementPath = `/tmp/rayflow/jobs/${normalizedJobName(draft.jobName)}.sql`;
  return commandLine([
    'curl -X POST "$SQL_GATEWAY_URL/v1/sessions/$SESSION_HANDLE/statements"',
    "-H 'Content-Type: application/json'",
    `--data-binary @${shellQuote(statementPath)}`,
  ]);
}
