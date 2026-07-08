export function objectTypeLabel(type?: string | null) {
  if (type === 'MATERIALIZED_VIEW') return '物化视图';
  if (type === 'VIEW') return '视图';
  return '表';
}

export function buildStarRocksQuickCommands(databaseName: string, objectName: string) {
  const commands = [
    { label: '查看库', sql: 'SHOW DATABASES;' },
  ];
  if (databaseName) {
    commands.push(
      { label: '查看对象', sql: `SHOW FULL TABLES FROM ${quoteSqlIdentifier(databaseName)};` },
      { label: '建表模板', sql: buildCreateTableTemplate(databaseName) },
      { label: '物化视图模板', sql: buildMaterializedViewTemplate(databaseName) },
    );
  }
  if (databaseName && objectName) {
    const qualifiedName = `${quoteSqlIdentifier(databaseName)}.${quoteSqlIdentifier(objectName)}`;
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

export function extractStarRocksObjectComment(createSql?: string) {
  const sql = createSql?.trim();
  if (!sql) return '';

  const beforeTableOptions = sql.split(/\b(?:DISTRIBUTED|ORDER\s+BY|REFRESH|PROPERTIES|AS)\b/i)[0] ?? sql;
  const matches = Array.from(beforeTableOptions.matchAll(/\bCOMMENT\s+('(?:''|\\'|[^'])*'|"(?:\\"|[^"])*")/gi));
  const literal = matches.at(-1)?.[1];
  if (!literal) return '';

  return unquoteSqlString(literal);
}

function unquoteSqlString(literal: string) {
  const quote = literal[0];
  const body = literal.slice(1, -1);
  if (quote === "'") {
    return body.replaceAll("\\'", "'").replaceAll("''", "'");
  }
  return body.replaceAll('\\"', '"').replaceAll('""', '"');
}

function buildCreateTableTemplate(databaseName: string) {
  return `CREATE TABLE ${quoteSqlIdentifier(databaseName)}.\`example_table\` (
  id BIGINT,
  name VARCHAR(128)
)
DUPLICATE KEY(id)
DISTRIBUTED BY HASH(id) BUCKETS 8
PROPERTIES ("replication_num" = "1");`;
}

function buildMaterializedViewTemplate(databaseName: string) {
  return `CREATE MATERIALIZED VIEW ${quoteSqlIdentifier(databaseName)}.\`example_mv\`
DISTRIBUTED BY RANDOM
REFRESH ASYNC
PROPERTIES ("replication_num" = "1")
AS
SELECT *
FROM ${quoteSqlIdentifier(databaseName)}.\`source_table\`
LIMIT 1000;`;
}
