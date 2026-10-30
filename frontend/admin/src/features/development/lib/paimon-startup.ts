const IDENTIFIER = '(?:`(?:``|[^`])+`|"(?:""|[^"])+"|[\\p{L}_][\\p{L}\\p{N}_$-]*)';
const TABLE_REFERENCE = new RegExp(`\\b(?:FROM|JOIN)\\s+(${IDENTIFIER}(?:\\s*\\.\\s*${IDENTIFIER}){0,2})`, 'giu');

function unquoteIdentifier(value: string) {
  const trimmed = value.trim();
  if (trimmed.startsWith('`') && trimmed.endsWith('`')) return trimmed.slice(1, -1).replaceAll('``', '`');
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) return trimmed.slice(1, -1).replaceAll('""', '"');
  return trimmed;
}

function splitIdentifier(value: string) {
  return value.split(/\s*\.\s*/u).map(unquoteIdentifier);
}

function stripComments(sql: string) {
  let result = '';
  let quote = '';
  let lineComment = false;
  let blockComment = false;
  for (let index = 0; index < sql.length; index += 1) {
    const current = sql[index] ?? '';
    const next = sql[index + 1] ?? '';
    if (lineComment) {
      if (current === '\n') {
        result += '\n';
        lineComment = false;
      } else result += ' ';
      continue;
    }
    if (blockComment) {
      if (current === '*' && next === '/') {
        result += '  ';
        index += 1;
        blockComment = false;
      } else result += current === '\n' ? '\n' : ' ';
      continue;
    }
    if (quote) {
      result += current;
      if (current === quote && next === quote) {
        result += next;
        index += 1;
      } else if (current === quote) quote = '';
      continue;
    }
    if (current === '-' && next === '-') {
      result += '  ';
      index += 1;
      lineComment = true;
    } else if (current === '/' && next === '*') {
      result += '  ';
      index += 1;
      blockComment = true;
    } else {
      result += current;
      if (current === "'" || current === '"' || current === '`') quote = current;
    }
  }
  return result;
}

/** Best-effort fallback when persisted lineage has no Paimon source edge. */
export function extractPaimonSourceTables(sql: string | undefined) {
  if (!sql) return [];
  const visibleSql = stripComments(sql);
  const paimonCatalogs = new Map([['paimon', 'default']]);
  const catalogPattern = new RegExp(`\\bCREATE\\s+(?:TEMPORARY\\s+)?CATALOG\\s+(${IDENTIFIER})([\\s\\S]*?)(?=;|$)`, 'giu');
  for (const match of visibleSql.matchAll(catalogPattern)) {
    if (/['"](?:type|connector)['"]\s*=\s*['"]paimon['"]/iu.test(match[2] ?? '')) {
      const catalog = unquoteIdentifier(match[1] ?? '').toLowerCase();
      const defaultDb = /['"]default-database['"]\s*=\s*['"]([^'"]+)['"]/iu.exec(match[2] ?? '')?.[1] ?? 'default';
      paimonCatalogs.set(catalog, defaultDb);
    }
  }

  const usePattern = new RegExp(`\\bUSE\\s+(?:CATALOG\\s+)?(${IDENTIFIER}(?:\\s*\\.\\s*${IDENTIFIER})?)`, 'giu');
  const useStatements = [...visibleSql.matchAll(usePattern)].map((match) => ({
    offset: match.index ?? 0,
    parts: splitIdentifier(match[1] ?? '').map((part) => part.toLowerCase()),
    catalogOnly: /^\s*USE\s+CATALOG\b/iu.test(match[0]),
  }));
  // Catalog variables expand to CREATE CATALOG ...; USE CATALOG ... .
  // Source discovery runs against unexpanded SQL, so preserve that context here.
  const catalogVariablePattern = /\$\{([\p{L}\p{N}_$-]*paimon[\p{L}\p{N}_$-]*-catalog)\}/giu;
  for (const match of visibleSql.matchAll(catalogVariablePattern)) {
    const catalog = (match[1] ?? '').slice(0, -'-catalog'.length).toLowerCase();
    if (!catalog) continue;
    paimonCatalogs.set(catalog, 'default');
    useStatements.push({ offset: match.index ?? 0, parts: [catalog], catalogOnly: true });
  }
  useStatements.sort((left, right) => left.offset - right.offset);

  const tables = new Set<string>();
  for (const match of visibleSql.matchAll(TABLE_REFERENCE)) {
    const raw = match[1] ?? '';
    const tail = visibleSql.slice((match.index ?? 0) + match[0].length).trimStart();
    if (tail.startsWith('(')) continue;
    const parts = splitIdentifier(raw);
    const activeUse = [...useStatements].reverse().find((entry) => entry.offset < (match.index ?? 0));
    let activeCatalog = '';
    let activeDatabase = 'default';
    if (activeUse?.catalogOnly) {
      activeCatalog = activeUse.parts[0] ?? '';
      activeDatabase = paimonCatalogs.get(activeCatalog) ?? 'default';
    } else if (activeUse?.parts.length === 2) {
      [activeCatalog, activeDatabase] = activeUse.parts;
    } else if (activeUse?.parts.length === 1) {
      activeCatalog = activeUse.parts[0] ?? '';
      activeDatabase = paimonCatalogs.get(activeCatalog) ?? 'default';
    }
    if (parts.length === 3 && paimonCatalogs.has(parts[0].toLowerCase())) tables.add(parts.join('.'));
    else if (parts.length === 2 && paimonCatalogs.has(activeCatalog)) tables.add(`${activeCatalog}.${parts[0]}.${parts[1]}`);
    else if (parts.length === 1 && paimonCatalogs.has(activeCatalog)) tables.add(`${activeCatalog}.${activeDatabase}.${parts[0]}`);
  }
  return [...tables].sort((left, right) => left.localeCompare(right));
}
