// @vitest-environment jsdom
'use client';
import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { FieldProps } from '@/components/ui/field';
import type { ModalProps } from '@/components/ui/modal';
import type { SelectFieldProps } from '@/components/ui/select';
import type { SchedulerWorkflowBundle } from '@/shared/api';
import { useSchedulerWorkflowTransfer } from './scheduler-workflow-transfer';
const api = vi.hoisted(() => ({ preview: vi.fn(), import: vi.fn() }));
vi.mock('@/shared/api', () => ({ ApiError: class extends Error {}, previewSchedulerWorkflowImport: api.preview, importSchedulerWorkflow: api.import, exportSchedulerWorkflow: vi.fn(), getListSchedulerWorkflowsQueryKey: () => ['/api/scheduler/workflows'] }));
vi.mock('@/components/ui', () => ({
  Field: ({ label, hint, ...props }: FieldProps) => <label>{label}<input aria-label={label} {...props} /><span>{hint}</span></label>,
  Modal: ({ open, children, onSubmit, submitDisabled, submitLoading }: ModalProps) => open ? <div role="dialog">{children}<button disabled={submitDisabled || submitLoading} onClick={() => void onSubmit?.()}>导入</button></div> : null,
  SelectField: ({ label, options, value, onValueChange, searchValue, onSearchChange }: SelectFieldProps) => <div><input aria-label={`${label}搜索`} value={searchValue ?? ''} onChange={e => onSearchChange?.(e.target.value)} /><select aria-label={label} value={value} onChange={e => onValueChange(e.target.value)}><option value="">请选择</option>{options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select></div>,
}));
let root: Root;
let client: QueryClient;
let state: ReturnType<typeof useSchedulerWorkflowTransfer>;
const imported = vi.fn();
function Harness() {
  const transfer = useSchedulerWorkflowTransfer(vi.fn(), imported);
  useEffect(() => { state = transfer; }, [transfer]);
  return transfer.importModal;
}
function bundle(): SchedulerWorkflowBundle {
  return { format: 'rayflow-scheduler-workflow', formatVersion: 1, workflow: { workflowName: 'source' }, definition: { nodes: [{ nodeKey: 'one' }, { nodeKey: 'two' }], edges: [], variables: [] }, bindings: [{ nodeKey: 'one', jobName: 'first', jobType: 'SQL', runtimeMode: 'BATCH' }, { nodeKey: 'two', jobName: 'second', jobType: 'SQL', runtimeMode: 'BATCH' }] };
}
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  api.preview.mockReset(); api.import.mockReset(); imported.mockReset();
  api.preview.mockResolvedValue({ jobs: [{ id: 1, name: 'first', type: 'SQL', runtimeMode: 'BATCH' }, { id: 2, name: 'second', type: 'SQL', runtimeMode: 'BATCH' }], channels: [], nameConflict: true });
  api.import.mockResolvedValue({ id: 10 });
  const container = document.createElement('div'); document.body.append(container); root = createRoot(container);
  client = new QueryClient();
  await act(async () => root.render(<QueryClientProvider client={client}><Harness /></QueryClientProvider>));
  await act(async () => state.openImport());
});
afterEach(async () => { await act(async () => root.unmount()); client.clear(); document.body.innerHTML = ''; vi.unstubAllGlobals(); });
async function upload(data: unknown) {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, 'files', { configurable: true, value: [{ size: 100, text: async () => JSON.stringify(data) }] });
  await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
}
async function inputValue(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  await act(async () => input.dispatchEvent(new Event('input', { bubbles: true })));
}
it('imports target mappings and clears the original-name conflict after renaming', async () => {
  await upload(bundle());
  expect(document.body.textContent).toContain('已有同名工作流');
  await inputValue(document.querySelector('input[aria-label="新工作流名称"]')!, 'copy');
  expect(document.body.textContent).not.toContain('已有同名工作流');
  await act(async () => document.querySelector<HTMLButtonElement>('button')!.click());
  expect(api.import).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ workflowName: 'copy', jobMappings: { one: 1, two: 2 } }));
  expect(imported).toHaveBeenCalledWith('copy');
});
it('keeps node searches independent and preserves selected labels', async () => {
  await upload(bundle());
  const searches = document.querySelectorAll<HTMLInputElement>('input[aria-label="目标作业搜索"]');
  await inputValue(searches[0], 'no match');
  expect(searches[1].value).toBe('');
  const selects = document.querySelectorAll<HTMLSelectElement>('select');
  expect(selects[0].selectedOptions[0].textContent).toContain('first');
  expect(selects[1].selectedOptions[0].textContent).toContain('second');
});
it('does not treat inherited object keys as selected mappings', async () => {
  const data = bundle(); data.bindings[0].nodeKey = 'toString'; data.bindings[0].jobName = 'missing'; data.definition.nodes![0].nodeKey = 'toString';
  await upload(data);
  expect(document.body.textContent).toContain('1 个节点待选择');
  expect(document.querySelector<HTMLButtonElement>('button')!.disabled).toBe(true);
});
it('rejects unsupported files and keeps the dialog on import failure', async () => {
  await upload({ ...bundle(), formatVersion: 99 });
  expect(api.preview).not.toHaveBeenCalled();
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('不支持');
  await upload(bundle());
  await inputValue(document.querySelector('input[aria-label="新工作流名称"]')!, 'renamed');
  api.import.mockRejectedValue(new Error('名称冲突'));
  await act(async () => document.querySelector<HTMLButtonElement>('button')!.click());
  expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('名称冲突');
});
