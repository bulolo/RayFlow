'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Braces } from 'lucide-react';
import { Button } from '@/components/ui';
import { runtimeFlinkConfigError, runtimeConfigEntries, serializeRuntimeConfigEntries, type RuntimeConfigEntry } from '../lib/runtime-flink-config';

export function RuntimeFlinkConfigEditor({ value, onChange, onValidationChange, description }: {
  description?: ReactNode;
  value: string;
  onChange: (value: string) => void;
  onValidationChange: (invalid: boolean) => void;
}) {
  const id = useId();
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const [mode, setMode] = useState<'visual' | 'json'>(() => runtimeFlinkConfigError(value) ? 'json' : 'visual');
  const [draft, setDraft] = useState(() => ({ source: value, entries: runtimeConfigEntries(value) }));
  if (draft.source !== value) setDraft({ source: value, entries: runtimeConfigEntries(value) });
  const serialized = serializeRuntimeConfigEntries(draft.entries);
  const jsonError = runtimeFlinkConfigError(value);
  const error = mode === 'visual' ? jsonError ?? serialized.error : jsonError;
  useEffect(() => {
    onValidationChange(Boolean(error));
    if (error && detailsRef.current) detailsRef.current.open = true;
  }, [error, onValidationChange]);

  function update(entries: RuntimeConfigEntry[]) {
    const next = serializeRuntimeConfigEntries(entries);
    const source = next.json ?? value;
    setDraft({ source, entries });
    if (next.json !== undefined) onChange(next.json);
  }

  function formatJson() {
    if (jsonError) return;
    onChange(JSON.stringify(JSON.parse(value.trim() || '{}'), null, 2));
  }

  return (
    <details ref={detailsRef} className="group rounded-xl border border-border bg-white">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className="text-muted-foreground transition-transform group-open:rotate-90">›</span>
        高级 Flink 配置
        <span className={`ml-auto text-xs font-normal ${error ? 'text-red-600' : 'text-muted-foreground'}`}>
          {error ? '配置待修正' : `已配置 ${draft.entries.length} 项`}
        </span>
      </summary>
      <div className="space-y-3 border-t border-border-subtle p-4">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={mode === 'json' ? id : `${id}-key-0`} className="text-xs font-medium text-muted-foreground">配置内容</label>
          <div className="flex gap-1 rounded-lg border border-border bg-slate-50 p-0.5" role="group" aria-label="配置编辑模式">
            {(['visual', 'json'] as const).map((item) => (
              <button key={item} type="button" aria-pressed={mode === item}
                disabled={mode !== item && Boolean(error)} onClick={() => setMode(item)}
                className={`rounded-md px-3 py-1 text-xs disabled:opacity-40 ${mode === item ? 'bg-white font-bold shadow-sm' : 'text-muted-foreground'}`}>
                {item === 'visual' ? '配置项' : 'JSON'}
              </button>
            ))}
          </div>
        </div>
        {mode === 'json' || jsonError ? (
          <div className="space-y-2">
            <div className="flex justify-end">
              <Button type="button" size="sm" variant="ghost" aria-label="格式化 JSON" title="格式化 JSON"
                disabled={Boolean(jsonError)} onClick={formatJson}>
                <Braces className="h-4 w-4" />
              </Button>
            </div>
            <textarea id={id} className="min-h-48 w-full rounded-lg border border-border bg-white p-3 font-mono text-xs"
              value={value} onChange={(event) => onChange(event.target.value)} aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined}
              placeholder={'{\n  "jobmanager.memory.off-heap.size": "512m"\n}'} />
          </div>
        ) : (
          <div className="space-y-2">
            {draft.entries.map((entry, index) => (
              <div key={index} className="grid grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_auto] gap-2">
                <input id={`${id}-key-${index}`} aria-label={`配置项 ${index + 1} 名称`} value={entry.key}
                  onChange={(event) => update(draft.entries.map((row, i) => i === index ? { ...row, key: event.target.value } : row))}
                  placeholder="例如 jobmanager.memory.heap.size" className="min-w-0 rounded-md border border-border px-2 py-2 font-mono text-xs" />
                <input aria-label={`配置项 ${index + 1} 值`} value={String(entry.value)}
                  onChange={(event) => update(draft.entries.map((row, i) => i === index ? { ...row, value: event.target.value } : row))}
                  placeholder="例如 4096m" className="min-w-0 rounded-md border border-border px-2 py-2 text-xs" />
                <Button type="button" size="sm" variant="ghost" aria-label={`删除配置项 ${index + 1}`}
                  onClick={() => update(draft.entries.filter((_, i) => i !== index))}>删除</Button>
              </div>
            ))}
            {!draft.entries.length && <p className="text-xs text-muted-foreground">暂无默认配置，可逐项添加或切换到 JSON 粘贴。</p>}
            <Button type="button" size="sm" onClick={() => update([...draft.entries, { key: '', value: '' }])}>添加配置项</Button>
          </div>
        )}
        {error && <p id={`${id}-error`} role="alert" className="text-xs text-red-600">{error}。修正后可保存或切换模式。</p>}
        {description && <p className="text-xs leading-5 text-muted-foreground">{description}</p>}
      </div>
    </details>
  );
}
