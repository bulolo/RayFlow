const PLACEHOLDER_PATTERN = /\$\{([A-Za-z_][A-Za-z0-9_-]*)\}/g;

export function extractSqlPlaceholders(sql?: string): string[] {
  if (!sql) return [];
  const names = new Set<string>();
  for (const match of sql.matchAll(PLACEHOLDER_PATTERN)) {
    const name = match[1]?.trim();
    if (name) names.add(name);
  }
  return Array.from(names);
}

export function normalizeVariableName(value: string): string {
  return value.trim().replace(/\s+/g, '_');
}
