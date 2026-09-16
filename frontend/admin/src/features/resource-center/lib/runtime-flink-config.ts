import { jsonLanguage } from '@codemirror/lang-json';

export function runtimeFlinkConfigError(text?: string): string | undefined {
  if (!text?.trim()) return undefined;
  if (text.length > 65536) return '高级 Flink 配置不能超过 65536 字符';
  try {
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return '请输入 JSON 对象';
    const names = new Set<string>();
    for (const property of jsonLanguage.parser.parse(text).topNode.getChild('Object')?.getChildren('Property') ?? []) {
      const name = property.getChild('PropertyName');
      if (!name) continue;
      const key = JSON.parse(text.slice(name.from, name.to)) as string;
      if (names.has(key)) return `配置项 ${key} 重复`;
      names.add(key);
    }
    for (const [key, item] of Object.entries(value)) {
      if (!key.trim() || key !== key.trim()) return '配置名称不能为空或包含首尾空格';
      if (typeof item === 'number' && !Number.isFinite(item)) return `${key} 必须为有限数字`;
      if (!['string', 'number', 'boolean'].includes(typeof item) || item === null) return `${key} 必须为字符串、数字或布尔值`;
    }
  } catch { return 'JSON 格式有误，请检查引号、逗号和括号'; }
  return undefined;
}

export type RuntimeConfigEntry = { key: string; value: string | number | boolean };

export function runtimeConfigEntries(text: string): RuntimeConfigEntry[] {
  if (runtimeFlinkConfigError(text)) return [];
  return Object.entries(JSON.parse(text.trim() || '{}') as Record<string, RuntimeConfigEntry['value']>)
    .map(([key, value]) => ({ key, value }));
}

export function serializeRuntimeConfigEntries(entries: RuntimeConfigEntry[]): { json?: string; error?: string } {
  const keys = new Set<string>();
  for (const entry of entries) {
    if (!entry.key.trim() || entry.key !== entry.key.trim()) return { error: '配置名称不能为空或包含首尾空格' };
    if (keys.has(entry.key)) return { error: `配置项 ${entry.key} 重复` };
    keys.add(entry.key);
  }
  const json = JSON.stringify(Object.fromEntries(entries.map(({ key, value }) => [key, value])), null, 2);
  const error = runtimeFlinkConfigError(json);
  return error ? { error } : { json };
}
