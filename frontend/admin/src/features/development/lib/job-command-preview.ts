import type { FlinkJarResourceResponse, FlinkJobRequest } from '@/shared/api';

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

function sqlLiteral(value: string) {
  return value.replaceAll("'", "''");
}

function normalizedJobName(name?: string) {
  return (name || 'rayflow-job').trim().replaceAll(/\s+/g, '-').toLowerCase();
}

function splitSqlStatements(sql?: string) {
  const statements: string[] = [];
  let current = '';
  let quote: "'" | '"' | '`' | null = null;
  let lineComment = false;
  let blockComment = false;

  for (let index = 0; index < (sql ?? '').length; index += 1) {
    const char = sql?.[index] ?? '';
    const next = sql?.[index + 1] ?? '';
    current += char;

    if (lineComment) {
      if (char === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      if (char === '*' && next === '/') {
        current += next;
        index += 1;
        blockComment = false;
      }
      continue;
    }
    if (quote) {
      if (char === quote) quote = null;
      if (char === '\\' && next) {
        current += next;
        index += 1;
      }
      continue;
    }
    if (char === '-' && next === '-') {
      current += next;
      index += 1;
      lineComment = true;
      continue;
    }
    if (char === '/' && next === '*') {
      current += next;
      index += 1;
      blockComment = true;
      continue;
    }
    if (char === "'" || char === '"' || char === '`') {
      quote = char;
      continue;
    }
    if (char === ';') {
      const statement = current.trim();
      if (statement) statements.push(statement.replace(/;+\s*$/, ''));
      current = '';
    }
  }
  const tail = current.trim();
  if (tail) statements.push(tail.replace(/;+\s*$/, ''));
  return statements;
}

function statementType(statement: string) {
  const cleaned = cleanStatementForPreview(statement);
  if (/^\$\{[^}]+}/.test(cleaned)) {
    return 'VARIABLE';
  }
  const normalized = cleaned
    .split(/\s+/, 1)[0]
    ?.toUpperCase();
  return normalized ?? '';
}

function cleanStatementForPreview(statement: string) {
  return statement
    .replace(/^\s*(?:--[^\n]*\n|\/\*[\s\S]*?\*\/\s*)+/g, '')
    .trim();
}

function stripSqlTokenQuotes(value: string) {
  const normalized = value.trim();
  if (normalized.length < 2) return normalized;
  const first = normalized[0];
  const last = normalized[normalized.length - 1];
  return first === last && (first === "'" || first === '"' || first === '`')
    ? normalized.slice(1, -1).trim()
    : normalized;
}

export function findLastSqlSetValue(sql: string | undefined, optionKey: string) {
  let matchedValue: string | undefined;
  for (const statement of splitSqlStatements(sql)) {
    const normalized = cleanStatementForPreview(statement);
    if (!/^SET\s+/i.test(normalized)) continue;
    const expression = normalized.replace(/^SET\s+/i, '');
    const equalsIndex = expression.indexOf('=');
    if (equalsIndex < 1) continue;
    const key = stripSqlTokenQuotes(expression.slice(0, equalsIndex)).toLowerCase();
    if (key !== optionKey.toLowerCase()) continue;
    matchedValue = stripSqlTokenQuotes(expression.slice(equalsIndex + 1));
  }
  return matchedValue;
}

function maskSqlComments(sql: string) {
  let masked = '';
  let quote: "'" | '"' | '`' | null = null;
  let lineComment = false;
  let blockComment = false;
  for (let index = 0; index < sql.length; index += 1) {
    const char = sql[index] ?? '';
    const next = sql[index + 1] ?? '';
    if (lineComment) {
      masked += char === '\n' ? '\n' : ' ';
      if (char === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      masked += ' ';
      if (char === '*' && next === '/') {
        masked += ' ';
        index += 1;
        blockComment = false;
      }
      continue;
    }
    if (quote) {
      masked += char;
      if (char === quote) quote = null;
      if (char === '\\' && next) {
        masked += next;
        index += 1;
      }
      continue;
    }
    if (char === '-' && next === '-') {
      masked += '  ';
      index += 1;
      lineComment = true;
      continue;
    }
    if (char === '/' && next === '*') {
      masked += '  ';
      index += 1;
      blockComment = true;
      continue;
    }
    masked += char;
    if (char === "'" || char === '"' || char === '`') quote = char;
  }
  return masked;
}

export function replaceLastSqlRuntimeMode(sql: string | undefined, runtimeMode: 'BATCH' | 'STREAMING') {
  if (!sql) return sql;
  const executableSql = maskSqlComments(sql);
  const pattern = /SET\s+(['"`]?)execution\.runtime-mode\1\s*=\s*(['"`]?)(BATCH|STREAMING)\2/gi;
  let lastMatch: RegExpExecArray | null = null;
  for (let match = pattern.exec(executableSql); match; match = pattern.exec(executableSql)) {
    lastMatch = match;
  }
  if (!lastMatch || lastMatch.index === undefined) return sql;
  const currentValue = lastMatch[3];
  const valueOffset = lastMatch[0].lastIndexOf(currentValue);
  const valueStart = lastMatch.index + valueOffset;
  return `${sql.slice(0, valueStart)}${runtimeMode}${sql.slice(valueStart + currentValue.length)}`;
}

export function getSqlRuntimeModeWarning(sql: string | undefined, selectedRuntimeMode: string | undefined) {
  const sqlRuntimeMode = findLastSqlSetValue(sql, 'execution.runtime-mode')?.trim().toUpperCase();
  if (!sqlRuntimeMode || sqlRuntimeMode === (selectedRuntimeMode || 'STREAMING').toUpperCase()) return undefined;
  const label = sqlRuntimeMode === 'BATCH'
    ? '批处理'
    : sqlRuntimeMode === 'STREAMING'
      ? '流处理'
      : undefined;
  return label
    ? `SQL SET 为“${label}”，请将运行模式同步为“${label}”后再保存。`
    : `SQL SET 的 execution.runtime-mode 值“${sqlRuntimeMode}”无效，请修正后再保存。`;
}

function variablePlaceholder(statement: string) {
  return cleanStatementForPreview(statement).match(/^\$\{[^}]+}/)?.[0] ?? statement.trim().split(/\s+/, 1)[0] ?? '${variable}';
}

function statementExample(statement: string) {
  const cleaned = cleanStatementForPreview(statement)
    .replace(/^\$\{[^}]+\}\s*/u, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .find((line) => !line.startsWith('--') && !line.startsWith('#'));
  if (!cleaned) {
    return '';
  }
  return cleaned.length > 96 ? `${cleaned.slice(0, 96)}...` : cleaned;
}

function statementPreviewLabel(statement: string, index: number) {
  const type = statementType(statement);
  if (type === 'VARIABLE') {
    const example = statementExample(statement);
    return [
      `替换变量 ${variablePlaceholder(statement)} 后作为前置 SQL #${index + 1}`,
      example ? `本作业示例：${example}` : '',
    ].filter(Boolean);
  }
  const example = statementExample(statement);
  return [
    `提交前置 ${type || 'SQL'} 语句 #${index + 1}`,
    example ? `本作业示例：${example}` : '',
  ].filter(Boolean);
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

export function buildSqlGatewayCommand(draft: FlinkJobRequest, dependencies: FlinkJarResourceResponse[]) {
  const sessionName = `rayflow-submit-session-${normalizedJobName(draft.jobName)}`;
  const statements = splitSqlStatements(draft.content);
  const preStatements = statements.filter((statement) => statementType(statement) !== 'INSERT');
  const insertStatements = statements.filter((statement) => statementType(statement) === 'INSERT');
  const lines = [
    '# RayFlow SQL Gateway 提交预览：按后端运行/调试真实顺序展示。',
    '# 注：这些语句都来自同一份作业 SQL；后端会先解析变量和版本快照，再拆分提交。',
    '',
    `OPEN SESSION ${sessionName}`,
  ];

  const dependencyUris = dependencies
    .map((resource) => resource.storageUri)
    .filter((uri): uri is string => Boolean(uri?.trim()));
  if (dependencyUris.length) {
    lines.push('', `# 1. 加载依赖 JAR (${dependencyUris.length})`);
    dependencies.forEach((resource) => {
      if (!resource.storageUri?.trim()) return;
      const label = [resource.resourceName, resource.resourceVersion].filter(Boolean).join(':') || `resource-${resource.id ?? 'unknown'}`;
      lines.push(`# ${label}`);
      lines.push(`ADD JAR '${sqlLiteral(resource.storageUri)}';`);
    });
  } else {
    lines.push('', '# 1. 当前作业未绑定依赖 JAR。');
  }

  lines.push(
    '',
    '# 2. 设置作业名称',
    `SET 'pipeline.name' = '${sqlLiteral(draft.jobName || 'rayflow-flink-job')}';`,
    '',
  );

  if (!statements.length) {
    lines.push('', '# 3. 当前 SQL 内容为空，后端会拒绝提交。');
    return lines.join('\n');
  }

  lines.push(
    '',
    `# 3. 从同一份 SQL 中先执行前置语句 (${preStatements.length})`,
    '# 变量占位符会在后端提交前替换为实际 SQL 片段；不是单独执行占位符文本。',
  );
  if (preStatements.length) {
    preStatements.forEach((statement, index) => {
      lines.push(...statementPreviewLabel(statement, index));
    });
  } else {
    lines.push('# 无前置 SQL。');
  }

  lines.push(
    '',
    '# 4. 再从同一份 SQL 中提交 DML',
  );
  if (insertStatements.length === 1) {
    lines.push('提交 INSERT 语句');
    lines.push(`本作业示例：${statementExample(insertStatements[0]) || '当前 INSERT 语句'}`);
  } else if (insertStatements.length > 1) {
    lines.push(`合并提交 STATEMENT SET（${insertStatements.length} 条 INSERT）`);
    lines.push(`本作业示例：${statementExample(insertStatements[0]) || '当前 INSERT 语句'}`);
  } else {
    lines.push('# 无 INSERT，后端会把维护/DDL 作业标记为完成。');
  }

  lines.push('', 'CLOSE SESSION');

  return lines.join('\n');
}
