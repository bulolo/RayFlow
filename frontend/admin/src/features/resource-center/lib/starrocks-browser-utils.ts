export function objectTypeLabel(type?: string | null) {
  if (type === 'MATERIALIZED_VIEW') return '物化视图';
  if (type === 'VIEW') return '视图';
  return '表';
}

export function isStarRocksPaimonCatalog(catalogType?: string | null) {
  return catalogType?.trim().toLocaleLowerCase() === 'paimon';
}

export function formatStarRocksBrowserError(message?: string | null) {
  const detail = message?.trim().replace(/^(?:StarRocks 浏览失败：)+/, '').trim();
  return `StarRocks 浏览失败：${detail || '请检查连接、账号权限和默认库'}`;
}

export function buildStarRocksQuickCommands(catalogName: string, databaseName: string, objectName: string) {
  const commands = [
    { label: '查看 Catalog', sql: 'SHOW CATALOGS;' },
  ];
  if (catalogName) {
    commands.push({ label: '查看库', sql: `SHOW DATABASES FROM ${quoteSqlIdentifier(catalogName)};` });
  }
  if (databaseName) {
    const databaseQualifiedName = catalogName
      ? `${quoteSqlIdentifier(catalogName)}.${quoteSqlIdentifier(databaseName)}`
      : quoteSqlIdentifier(databaseName);
    commands.push(
      { label: '查看对象', sql: `SHOW FULL TABLES FROM ${databaseQualifiedName};` },
      { label: '建表模板', sql: buildCreateTableTemplate(catalogName, databaseName) },
      { label: '物化视图模板', sql: buildMaterializedViewTemplate(catalogName, databaseName) },
    );
  }
  if (databaseName && objectName) {
    const qualifiedName = [catalogName, databaseName, objectName].filter(Boolean).map(quoteSqlIdentifier).join('.');
    commands.push(
      { label: '查询前 1000 行', sql: `SELECT * FROM ${qualifiedName} LIMIT 1000;` },
      { label: '查看 Schema', sql: `DESCRIBE ${qualifiedName};` },
      { label: '查看定义', sql: `SHOW CREATE TABLE ${qualifiedName};` },
    );
  }
  return commands;
}

export function quoteSqlIdentifier(identifier: string) {
  return `\`${identifier.replaceAll('`', '``')}\``;
}

export function matchesStarRocksTreeKeyword(keyword: string, ...values: Array<string | null | undefined>) {
  const normalizedKeyword = keyword.trim().toLocaleLowerCase();
  if (!normalizedKeyword) return true;
  return values.some((value) => value?.toLocaleLowerCase().includes(normalizedKeyword));
}

export function buildStarRocksMaterializedViewRefreshSql(catalogName: string, databaseName: string, objectName: string, force = false) {
  const materializedViewName = qualifyStarRocksObject(catalogName, databaseName, objectName);
  return `REFRESH MATERIALIZED VIEW ${materializedViewName}${force ? ' FORCE' : ''};`;
}

export function buildStarRocksMaterializedViewPartitionRefreshSql(catalogName: string, databaseName: string, objectName: string, start: string, end: string) {
  const materializedViewName = qualifyStarRocksObject(catalogName, databaseName, objectName);
  return `REFRESH MATERIALIZED VIEW ${materializedViewName} PARTITION START(${quoteSqlString(start.trim())}) END(${quoteSqlString(end.trim())});`;
}

export function buildStarRocksMaterializedViewCancelSql(catalogName: string, databaseName: string, objectName: string) {
  return `CANCEL REFRESH MATERIALIZED VIEW ${qualifyStarRocksObject(catalogName, databaseName, objectName)};`;
}

export function buildStarRocksMaterializedViewStatusSql(databaseName: string, objectName: string, status: 'ACTIVE' | 'INACTIVE') {
  return `ALTER MATERIALIZED VIEW ${quoteSqlIdentifier(databaseName)}.${quoteSqlIdentifier(objectName)} ${status};`;
}

export function buildStarRocksMaterializedViewDropSql(catalogName: string, databaseName: string, objectName: string) {
  return `DROP MATERIALIZED VIEW ${qualifyStarRocksObject(catalogName, databaseName, objectName)};`;
}

export function buildStarRocksExternalTableRefreshSql(catalogName: string, databaseName: string, objectName: string) {
  return `REFRESH EXTERNAL TABLE ${qualifyStarRocksObject(catalogName, databaseName, objectName)};`;
}

export function formatStarRocksColumnExtra(value?: string | null) {
  const normalized = value?.trim();
  if (!normalized || ['NONE', 'NULL'].includes(normalized.toUpperCase())) return '-';
  return normalized;
}

export function extractStarRocksObjectComment(createSql?: string) {
  const sql = createSql?.trim();
  if (!sql) return '';

  const beforeTableOptions = sql.split(/\b(?:DISTRIBUTED|ORDER\s+BY|REFRESH|PROPERTIES|AS)\b/i)[0] ?? sql;
  const matches = Array.from(beforeTableOptions.matchAll(/\bCOMMENT\s+('(?:''|\\'|[^'])*'|"(?:\\"|[^"])*")/gi));
  const literal = matches.at(-1)?.[1];
  if (!literal) return '';

  return unquoteSqlString(literal);
}

export type StarRocksPartitionOption = {
  end: string;
  name: string;
  range: string;
  source: 'name' | 'range' | 'row';
  start: string;
};

export function parseStarRocksPartitions(rows: Array<Record<string, unknown>>): StarRocksPartitionOption[] {
  return rows.map((row, index) => {
    const name = pickRowText(row, ['partitionname', 'partition_name', 'name', 'partition']) || `分区 ${index + 1}`;
    const range = pickRowText(row, ['range', 'partitionrange', 'partition_range', 'partitionvalue', 'partition_value', 'ranges', 'rangevalue', 'range_value']);
    const explicitStart = pickRowText(row, ['start', 'startdate', 'start_date', 'partitionstart', 'partition_start', 'lowerbound', 'lower_bound']);
    const explicitEnd = pickRowText(row, ['end', 'enddate', 'end_date', 'partitionend', 'partition_end', 'upperbound', 'upper_bound']);
    const parsedRange = parsePartitionRange(range);
    const parsedName = parsePartitionNameDateRange(name);
    const start = explicitStart || parsedRange.start || parsedName.start;
    const end = explicitEnd || parsedRange.end || parsedName.end;
    const source: StarRocksPartitionOption['source'] = explicitStart || explicitEnd
      ? 'row'
      : parsedRange.start || parsedRange.end
        ? 'range'
        : parsedName.start || parsedName.end
          ? 'name'
          : 'row';
    return { end, name, range, source, start };
  });
}

export function sortStarRocksPartitionRows(rows: Array<Record<string, unknown>>) {
  return [...rows].sort((left, right) => {
    const leftOption = parseStarRocksPartitions([left])[0];
    const rightOption = parseStarRocksPartitions([right])[0];
    return (rightOption.start || rightOption.name).localeCompare(leftOption.start || leftOption.name, 'zh-CN', { numeric: true });
  });
}

export function buildStarRocksRefreshTaskNameSql(databaseName: string, objectName: string) {
  const database = escapeSqlString(databaseName);
  const object = escapeSqlString(objectName);
  return `SELECT TASK_NAME
FROM information_schema.materialized_views
WHERE TABLE_SCHEMA = '${database}'
  AND TABLE_NAME = '${object}'
  AND TASK_NAME IS NOT NULL
LIMIT 20;`;
}

export function buildStarRocksRefreshHistorySql(taskNames: string[]) {
  const names = taskNames.map((taskName) => `'${escapeSqlString(taskName)}'`).join(', ');
  return `SELECT
  QUERY_ID,
  TASK_NAME,
  CREATE_TIME,
  FINISH_TIME,
  STATE,
  ERROR_CODE,
  ERROR_MESSAGE,
  PROGRESS,
  EXTRA_MESSAGE,
  PROPERTIES
FROM information_schema.task_runs
WHERE TASK_NAME IN (${names})
ORDER BY CREATE_TIME DESC
LIMIT 20;`;
}

export function extractStarRocksTaskNames(rows: Array<Record<string, unknown>>) {
  return rows.map((row) => stringifyPartitionValue(row.TASK_NAME ?? row.task_name)).filter(Boolean);
}

export function stringifyPartitionValue(value: unknown) {
  if (value == null) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

function escapeSqlString(value: string) {
  return value.replaceAll('\\', '\\\\').replaceAll("'", "''");
}

function quoteSqlString(value: string) {
  return `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
}

function qualifyStarRocksObject(catalogName: string, databaseName: string, objectName: string) {
  return [catalogName, databaseName, objectName].filter(Boolean).map(quoteSqlIdentifier).join('.');
}

function pickRowText(row: Record<string, unknown>, candidates: string[]) {
  const candidateSet = new Set(candidates.map(normalizePartitionKey));
  for (const [key, value] of Object.entries(row)) {
    if (candidateSet.has(normalizePartitionKey(key))) return stringifyPartitionValue(value);
  }
  return '';
}

function normalizePartitionKey(key: string) {
  return key.toLowerCase().replaceAll(/[^a-z0-9]/g, '');
}

function parsePartitionRange(range: string) {
  if (!range) return { end: '', start: '' };
  const startEndMatch = range.match(/START\s*\(\s*["']?([^"')]+)["']?\s*\).*END\s*\(\s*["']?([^"')]+)["']?\s*\)/i);
  if (startEndMatch?.[1] && startEndMatch[2]) {
    return { end: cleanPartitionBoundary(startEndMatch[2]), start: cleanPartitionBoundary(startEndMatch[1]) };
  }
  const bracketMatch = range.match(/[\[(]\s*["']?([^"',\])]+)["']?\s*,\s*["']?([^"'\])]+)["']?\s*[\])]/);
  if (bracketMatch?.[1] && bracketMatch[2]) {
    return { end: cleanPartitionBoundary(bracketMatch[2]), start: cleanPartitionBoundary(bracketMatch[1]) };
  }
  return { end: '', start: '' };
}

function parsePartitionNameDateRange(name: string) {
  const compactDateMatch = name.match(/(?:^|[^0-9])(\d{8})(?:[^0-9]|$)/);
  if (compactDateMatch?.[1]) return nextDateRange(compactDateMatch[1]);
  const dashedDateMatch = name.match(/(\d{4}-\d{2}-\d{2})/);
  return dashedDateMatch?.[1] ? nextDateRange(dashedDateMatch[1]) : { end: '', start: '' };
}

function nextDateRange(value: string) {
  const normalized = value.includes('-') ? value : `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
  const date = new Date(`${normalized}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return { end: '', start: '' };
  date.setUTCDate(date.getUTCDate() + 1);
  return { end: date.toISOString().slice(0, 10), start: normalized };
}

function cleanPartitionBoundary(value: string) {
  return value.trim().replace(/^MAXVALUE$/i, '').replace(/^MINVALUE$/i, '');
}

function unquoteSqlString(literal: string) {
  const quote = literal[0];
  const body = literal.slice(1, -1);
  if (quote === "'") {
    return body.replaceAll("\\'", "'").replaceAll("''", "'");
  }
  return body.replaceAll('\\"', '"').replaceAll('""', '"');
}

function buildCreateTableTemplate(catalogName: string, databaseName: string) {
  const databaseQualifiedName = [catalogName, databaseName].filter(Boolean).map(quoteSqlIdentifier).join('.');
  return `CREATE TABLE ${databaseQualifiedName}.\`example_table\` (
  id BIGINT,
  name VARCHAR(128)
)
DUPLICATE KEY(id)
DISTRIBUTED BY HASH(id) BUCKETS 8
PROPERTIES ("replication_num" = "1");`;
}

function buildMaterializedViewTemplate(catalogName: string, databaseName: string) {
  const databaseQualifiedName = [catalogName, databaseName].filter(Boolean).map(quoteSqlIdentifier).join('.');
  return `CREATE MATERIALIZED VIEW ${databaseQualifiedName}.\`example_mv\`
DISTRIBUTED BY RANDOM
REFRESH ASYNC
PROPERTIES ("replication_num" = "1")
AS
SELECT *
FROM ${databaseQualifiedName}.\`source_table\`
LIMIT 1000;`;
}
