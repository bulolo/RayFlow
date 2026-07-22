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
  const normalized = statement
    .replace(/^\s*(?:--[^\n]*\n|\/\*[\s\S]*?\*\/\s*)+/g, '')
    .trim()
    .split(/\s+/, 1)[0]
    ?.toUpperCase();
  return normalized ?? '';
}

function heredoc(path: string, content: string) {
  return [`cat > ${shellQuote(path)} <<'SQL'`, content.trim(), 'SQL'].join('\n');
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
  const statementPath = `/tmp/rayflow/jobs/${normalizedJobName(draft.jobName)}.sql`;
  const statementDir = `/tmp/rayflow/jobs/${normalizedJobName(draft.jobName)}-statements`;
  const sessionName = `rayflow-submit-session-${normalizedJobName(draft.jobName)}`;
  const statements = splitSqlStatements(draft.content);
  const preStatements = statements.filter((statement) => statementType(statement) !== 'INSERT');
  const insertStatements = statements.filter((statement) => statementType(statement) === 'INSERT');
  const dmlStatement = insertStatements.length > 1
    ? `EXECUTE STATEMENT SET BEGIN\n${insertStatements.map((statement) => `${statement};`).join('\n')}\nEND;`
    : insertStatements[0];
  const lines = [
    '# RayFlow SQL Gateway 提交预览，按后端运行/调试提交顺序展示。',
    '# 运行时后端会先解析变量和版本快照，再执行以下等价步骤。',
    'set -euo pipefail',
    ': "${SQL_GATEWAY_URL:?请先设置 SQL_GATEWAY_URL，例如 http://flink-sql-gateway:8083}"',
    '',
    `SQL_FILE=${shellQuote(statementPath)}`,
    `STATEMENT_DIR=${shellQuote(statementDir)}`,
    `SESSION_NAME=${shellQuote(sessionName)}`,
    'mkdir -p "$STATEMENT_DIR"',
    '',
    'json_escape() {',
    "  python3 -c 'import json,sys; print(json.dumps(sys.stdin.read()))'",
    '}',
    '',
    'execute_statement() {',
    '  local statement="$1"',
    '  local payload',
    '  payload=$(printf "%s" "$statement" | json_escape)',
    '  curl -fsS -X POST "$SQL_GATEWAY_URL/v1/sessions/$SESSION_HANDLE/statements" \\',
    "    -H 'Content-Type: application/json' \\",
    '    --data-binary "{\\"statement\\":${payload}}"',
    '}',
    '',
    'SESSION_HANDLE=$(curl -fsS -X POST "$SQL_GATEWAY_URL/v1/sessions" \\',
    "  -H 'Content-Type: application/json' \\",
    `  --data-binary "{\\"sessionName\\":\\"${sessionName}\\"}" | python3 -c 'import json,sys; print(json.load(sys.stdin)[\\"sessionHandle\\"])')`,
    '',
    'trap \'curl -fsS -X DELETE "$SQL_GATEWAY_URL/v1/sessions/$SESSION_HANDLE" >/dev/null || true\' EXIT',
  ];

  const dependencyUris = dependencies
    .map((resource) => resource.storageUri)
    .filter((uri): uri is string => Boolean(uri?.trim()));
  if (dependencyUris.length) {
    lines.push('', '# 1. 加载作业依赖 JAR：对应后端 SqlGatewayFlinkJobSubmitter.executeDependencyJars()');
    dependencies.forEach((resource) => {
      if (!resource.storageUri?.trim()) return;
      const label = [resource.resourceName, resource.resourceVersion].filter(Boolean).join(':') || `resource-${resource.id ?? 'unknown'}`;
      lines.push(`# ${label}`);
      lines.push(`execute_statement ${shellQuote(`ADD JAR '${sqlLiteral(resource.storageUri)}'`)}`);
    });
  } else {
    lines.push('', '# 1. 当前作业未绑定依赖 JAR。');
  }

  lines.push(
    '',
    '# 2. 设置 pipeline.name：对应后端 executePipelineNameSet()',
    `execute_statement ${shellQuote(`SET 'pipeline.name' = '${sqlLiteral(draft.jobName || 'rayflow-flink-job')}'`)}`,
    '',
  );

  if (!statements.length) {
    lines.push('', '# 3. 当前 SQL 内容为空，后端会拒绝提交。');
    return lines.join('\n');
  }

  lines.push(
    '',
    '# 3. 执行前置 SQL：对应后端对 DDL / SET / CALL 等非 INSERT 语句的逐条提交。',
  );
  if (preStatements.length) {
    preStatements.forEach((statement, index) => {
      const path = `${statementDir}/pre-${String(index + 1).padStart(2, '0')}.sql`;
      lines.push(heredoc(path, statement));
      lines.push(`execute_statement "$(cat ${shellQuote(path)})"`);
    });
  } else {
    lines.push('# 无前置 SQL。');
  }

  lines.push(
    '',
    '# 4. 提交 DML：单个 INSERT 直接提交；多个 INSERT 按后端逻辑合并为 EXECUTE STATEMENT SET。',
  );
  if (dmlStatement) {
    const dmlPath = `${statementDir}/dml.sql`;
    lines.push(heredoc(dmlPath, dmlStatement));
    lines.push(`execute_statement "$(cat ${shellQuote(dmlPath)})"`);
  } else {
    lines.push('# 无 INSERT，后端会把维护/DDL 作业标记为完成。');
  }

  return lines.join('\n');
}
