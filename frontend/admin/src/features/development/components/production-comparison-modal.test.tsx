// @vitest-environment jsdom
import { act, type ComponentProps, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ProductionComparisonModal } from './production-comparison-modal';

const fixture = vi.hoisted(() => ({ items: [] as Record<string, unknown>[] }));
vi.mock('@/shared/api', () => ({
  getFlinkJobComparisonSource: async () => ({ sourceName: 'source' }),
  compareConfiguredFlinkJobSource: async () => ({ items: fixture.items }),
  importFlinkJobSource: vi.fn(),
}));
vi.mock('@/shared/auth/workspace-permissions', () => ({
  useWorkspacePermissions: () => ({ data: {} }), hasWorkspacePermission: () => true,
}));
vi.mock('@/components/data-display/table-column-controls', () => ({
  ColumnFilterHeader: ({ label, activeValue, options, onChange }: {
    label: string; activeValue: string; options: { key: string; label: string }[]; onChange: (value: string) => void;
  }) => <select aria-label={label} value={activeValue} onChange={(event) => onChange(event.target.value)}>
    {options.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
  </select>,
}));
vi.mock('@/components/ui', () => ({
  Modal: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Button: ({ asChild, ...props }: ComponentProps<'button'> & { asChild?: boolean }) => asChild ? <span>{props.children}</span> : <button {...props} />,
  Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  Select: ({ value, options, onValueChange, 'aria-label': label }: {
    value: string; options: { value: string; label: string }[]; onValueChange: (value: string) => void; 'aria-label': string;
  }) => <select aria-label={label} value={value} onChange={(event) => onValueChange(event.target.value)}>
    {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
  </select>,
}));
vi.mock('./code-merge-diff-view', () => ({ CodeMergeDiffView: ({ left, right, languageKind }: { left: string; right: string; languageKind: string }) =>
  <div data-testid="diff" data-language={languageKind}>{left} | {right}</div> }));

let root: Root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div'); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); });

async function openDetail(type: string, difference: string) {
  fixture.items = [{ key: 'job', status: 'CHANGED', jobName: 'job', differences: [difference],
    localJobType: type, productionJobType: type, localSql: 'local content', productionSql: 'source content',
    localJobConfig: '{"local":true}', productionJobConfig: '{"source":true}' }];
  await act(async () => root.render(<ProductionComparisonModal open onOpenChange={vi.fn()} />));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
  const button = Array.from(document.querySelectorAll('button')).find((item) => item.textContent === '查看差异')!;
  await act(async () => button.click());
}

it('shows Shell script and working-directory differences without Flink settings', async () => {
  await openDetail('SHELL', 'SHELL');
  expect(document.querySelector('[data-testid="diff"]')?.getAttribute('data-language')).toBe('shell');
  expect(document.body.textContent).toContain('source content | local content');
  expect(document.body.textContent).not.toContain('并行度');
  const config = Array.from(document.querySelectorAll('button')).find((item) => item.textContent === '作业配置')!;
  await act(async () => config.click());
  expect(document.body.textContent).toContain('{"source":true} | {"local":true}');
});

it('shows StarRocks SQL and assertion settings without Flink settings', async () => {
  await openDetail('STARROCKS_SQL', 'SQL');
  expect(document.querySelector('[data-testid="diff"]')?.getAttribute('data-language')).toBe('sql');
  expect(document.body.textContent).toContain('source content | local content');
  expect(document.body.textContent).not.toContain('高级 Flink 配置');
  expect(Array.from(document.querySelectorAll('button')).some((item) => item.textContent === '作业配置')).toBe(true);
});

it('filters by either workspace job type and clears the type filter', async () => {
  fixture.items = [
    { key: 'sql', jobName: 'sql-job', localJobType: 'SQL', productionJobType: 'SQL' },
    { key: 'jar', jobName: 'jar-job', localJobType: 'JAR', productionJobType: 'JAR' },
    { key: 'shell', jobName: 'shell-job', localJobType: 'SHELL', productionJobType: 'SHELL' },
    { key: 'star', jobName: 'star-job', localJobType: 'STARROCKS_SQL', productionJobType: 'STARROCKS_SQL' },
    { key: 'mixed', jobName: 'mixed-job', localJobType: 'SQL', productionJobType: 'SHELL' },
  ].map((item) => ({ ...item, status: 'CHANGED', differences: [] }));
  await act(async () => root.render(<ProductionComparisonModal open onOpenChange={vi.fn()} />));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
  const rows = () => Array.from(document.querySelectorAll('tbody tr')).map((row) => row.textContent);
  const select = document.querySelector<HTMLSelectElement>('select[aria-label="作业类型"]')!;
  for (const [type, names] of [
    ['SHELL', ['shell-job', 'mixed-job']], ['STARROCKS_SQL', ['star-job']],
    ['SQL', ['sql-job', 'mixed-job']], ['JAR', ['jar-job']],
  ] as const) {
    await act(async () => { select.value = type; select.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(rows()).toHaveLength(names.length);
    names.forEach((name) => expect(rows().some((row) => row?.includes(name))).toBe(true));
  }
  const clear = Array.from(document.querySelectorAll('button')).find((button) => button.textContent === '清除筛选')!;
  await act(async () => clear.click());
  expect(rows()).toHaveLength(5);
});
