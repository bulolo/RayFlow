'use client';

import { useId, useState } from 'react';
import { draftMiB, draftQuantity, memoryDraft, switchMemoryUnit, validMemoryAmount, type MemoryDraft, type MemoryUnit } from '../lib/runtime-memory';

type Props = { label: string; disabled?: boolean; defaultMiB?: number } & (
  | { kind: 'quantity'; value?: string; onChange: (value: string) => void }
  | { kind: 'mib'; value?: number; onChange: (value: number | undefined) => void }
);

/** Keep an input draft so typing 0.5 or changing units never rounds/reinterprets the value. */
export function MemoryInput(props: Props) {
  const id = useId();
  const [state, setState] = useState<{ source: string | number | undefined; draft: MemoryDraft }>({ source: props.value, draft: memoryDraft(props.value ?? props.defaultMiB) });
  let draft = state.draft;
  if (!Object.is(state.source, props.value)) {
    draft = memoryDraft(props.value ?? props.defaultMiB);
    setState({ source: props.value, draft });
  }
  const amount = draftMiB(draft);
  const invalid = Boolean(draft.amount) && !validMemoryAmount(amount, props.kind === 'mib');
  function change(next: MemoryDraft) {
    if (props.kind === 'quantity') {
      const value = draftQuantity(next);
      setState({ source: value, draft: next });
      props.onChange(value);
    } else {
      const value = next.amount.trim() ? draftMiB(next) : undefined;
      setState({ source: value, draft: next });
      props.onChange(value);
    }
  }
  return <div>
    <label htmlFor={id} className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{props.label}</label>
    <div className="flex min-w-0 gap-1.5">
      <input id={id} inputMode="decimal" value={draft.amount} disabled={props.disabled} aria-invalid={invalid}
        aria-describedby={`${id}-hint`} placeholder={draft.legacy ? '确认后填写' : '内存大小'}
        className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-white px-2 text-sm outline-none focus:border-primary disabled:opacity-50 aria-[invalid=true]:border-rose-300"
        onChange={(event) => change({ amount: event.target.value, unit: draft.unit })} />
      <select aria-label={`${props.label}单位`} value={draft.unit} disabled={props.disabled}
        className="h-9 w-[4.5rem] shrink-0 rounded-lg border border-border bg-white px-1 text-xs outline-none focus:border-primary"
        onChange={(event) => setState({ ...state, draft: switchMemoryUnit(draft, event.target.value as MemoryUnit) })}>
        <option value="MiB">MiB</option><option value="GiB">GiB</option>
      </select>
    </div>
    <div id={`${id}-hint`}>
      {draft.legacy ? <p className="mt-1 text-[11px] text-amber-700">旧值：{draft.legacy}。单位含义待确认，未自动转换；确认后填写数字并选择单位。</p> : null}
      {invalid ? <p role="alert" className="mt-1 text-[11px] text-rose-600">{props.kind === 'mib' ? '请输入可精确换算为整数 MiB 的正数' : '请输入有效正数，不支持小于 KiB 的精度'}</p> : null}
    </div>
  </div>;
}
