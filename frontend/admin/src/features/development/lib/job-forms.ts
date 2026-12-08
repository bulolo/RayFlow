import type { JobResponse, JobRequest } from '@/shared/api';

export const SQL_PREVIEW_LIMIT = 50;
const PLACEHOLDER_PATTERN = /\$\{[A-Za-z_][A-Za-z0-9_-]*\}/;

export const defaultSql = `CREATE TEMPORARY TABLE demo_source (
  id BIGINT,
  name STRING
) WITH (
  'connector' = 'datagen',
  'rows-per-second' = '1',
  'fields.id.kind' = 'sequence',
  'fields.id.start' = '1',
  'fields.id.end' = '1000000',
  'fields.name.length' = '8'
);

SELECT id, name
FROM demo_source;`;

export type SqlSchemaMap = Record<string, string[]>;

export const emptyJobForm = (firstClusterId?: number): JobRequest => ({
  jobName: '',
  jobGroup: '',
  jobType: 'SQL',
  runtimeMode: 'STREAMING',
  submitType: 'SQL_GATEWAY',
  executionMode: 'standalone',
  clusterId: firstClusterId,
  content: '',
  generateLineage: true,
  mainClass: '',
  args: '',
  flinkConfig: '{}',
  parallelism: 1,
  jobManagerMemory: '',
  jobManagerCpu: undefined,
  taskManagerMemory: '',
  taskManagerCpu: undefined,
  taskSlots: undefined,
  description: '',
  jobTags: '',
  docUrl: '',
  savepointPath: '',
  applicationImage: '',
  jarUri: '',
  dependencyRefs: '',
  alertChannelId: undefined,
  alertRule: 'FAILED',
  alertRecipients: '',
});

export async function formatSql(sql: string): Promise<string> {
  const normalized = sql.replace(/\r\n/g, '\n').trim();
  if (!normalized) return '';
  if (PLACEHOLDER_PATTERN.test(normalized)) return normalized;
  try {
    const { format: formatWithSqlFormatter } = await import('sql-formatter');
    return formatWithSqlFormatter(normalized, {
      language: 'sql',
      keywordCase: 'upper',
      linesBetweenQueries: 2,
      tabWidth: 2,
    });
  } catch {
    return normalized;
  }
}

export function extractSqlSchema(sql: string): SqlSchemaMap {
  const schema: SqlSchemaMap = {};
  const tableRegex = /CREATE\s+(?:TEMPORARY\s+)?TABLE\s+([a-zA-Z_][\w.]*)\s*\(([\s\S]*?)\)\s*WITH/gi;

  for (const match of sql.matchAll(tableRegex)) {
    const tableName = match[1]?.split('.').pop()?.trim();
    const block = match[2] ?? '';
    if (!tableName) continue;

    const columns = block
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('--') && !line.startsWith('#'))
      .map((line) => line.replace(/,$/, ''))
      .map((line) => line.match(/^`?([a-zA-Z_][\w]*)`?\s+/)?.[1] ?? null)
      .filter((value): value is string => Boolean(value));

    schema[tableName] = Array.from(new Set(columns));
  }

  return schema;
}

export function formFromJob(job: JobResponse | null, firstClusterId?: number): JobRequest {
  if (!job) return emptyJobForm(firstClusterId);
  const isFlinkJob = job.jobType === 'SQL' || job.jobType === 'JAR';

  return {
    jobName: job.jobName ?? '',
    jobGroup: (job as JobResponse & { jobGroup?: string }).jobGroup ?? '',
    jobType: job.jobType ?? 'SQL',
    runtimeMode: isFlinkJob ? job.runtimeMode ?? 'STREAMING' : job.runtimeMode,
    submitType: isFlinkJob ? job.submitType ?? 'REST' : job.submitType,
    executionMode: job.executionMode ?? (job.jobType === 'SHELL' ? 'remote-shell' : job.jobType === 'STARROCKS_SQL' ? 'starrocks-sql' : 'standalone'),
    clusterId: isFlinkJob ? job.clusterId ?? firstClusterId : undefined,
    serverConnectionId: job.serverConnectionId,
    starrocksConnectionId: job.starrocksConnectionId,
    dataSourceConnectionId: job.dataSourceConnectionId,
    starrocksStatementType: job.starrocksStatementType ?? (job.jobType === 'STARROCKS_SQL' ? 'QUERY' : undefined),
    starrocksResultAssertions: job.starrocksResultAssertions,
    starrocksAssertionLogic: job.starrocksAssertionLogic ?? (job.jobType === 'STARROCKS_SQL' ? 'AND' : undefined),
    content: job.content ?? '',
    generateLineage: job.generateLineage ?? true,
    shellWorkingDirectory: job.shellWorkingDirectory ?? '',
    mainClass: job.mainClass ?? '',
    udfFunctionName: job.udfFunctionName ?? '',
    args: job.args ?? '',
    flinkConfig: job.flinkConfig ?? '{}',
    parallelism: job.parallelism ?? 1,
    jobManagerMemory: job.jobManagerMemory ?? '',
    jobManagerCpu: job.jobManagerCpu,
    taskManagerMemory: job.taskManagerMemory ?? '',
    taskManagerCpu: job.taskManagerCpu,
    taskSlots: job.taskSlots,
    description: job.description ?? '',
    jobTags: job.jobTags ?? '',
    docUrl: job.docUrl ?? '',
    savepointPath: job.savepointPath ?? '',
    applicationImage: job.applicationImage ?? '',
    jarUri: job.jarUri ?? '',
    dependencyRefs: job.dependencyRefs ?? '',
    alertChannelId: job.alertChannelId,
    alertRule: job.alertRule ?? 'FAILED',
    alertRecipients: job.alertRecipients ?? '',
  };
}
