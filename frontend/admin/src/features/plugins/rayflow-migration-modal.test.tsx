// @vitest-environment jsdom
import { act, type ComponentProps, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RayFlowMigrationModal } from './rayflow-migration-modal';

const mocks = vi.hoisted(() => ({ importJobs: vi.fn(), compare: vi.fn() }));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/stores/tenant-store', () => ({ useTenantStore: () => 'test' }));
vi.mock('@/shared/api/use-workspace-flink-runtimes', () => ({
  useWorkspaceFlinkRuntimes: () => ({ data: [{ id: 17, clusterName: 'prod', clusterType: 'standalone' }] }),
}));
vi.mock('@/shared/api', () => ({
  getFlinkJobComparisonSource: async () => ({ sourceName: 'source' }),
  compareConfiguredFlinkJobSource: mocks.compare,
  importFlinkJobSource: mocks.importJobs,
}));
vi.mock('@/components/ui', () => ({
  Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  Modal: ({ children, title }: { children: ReactNode; title: string }) => <section aria-label={title}>{children}</section>,
  Button: (props: ComponentProps<'button'>) => <button {...props} />,
  Select: ({ value, options, onValueChange, disabled, 'aria-label': label }: {
    value: string; options: { value: string; label: string }[];
    onValueChange: (value: string) => void; disabled?: boolean; 'aria-label'?: string;
  }) => <select aria-label={label} value={value} disabled={disabled} onChange={(event) => onValueChange(event.target.value)}>
    {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
  </select>,
}));

let root: Root;
let client: QueryClient;
const submit = () => Array.from(document.querySelectorAll('button')).find((button) => button.textContent?.includes('迁移选中'))!;

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  notifyManager.setScheduler(queueMicrotask);
  mocks.importJobs.mockReset().mockResolvedValue({ importedCount: 1, warnings: [] });
  mocks.compare.mockReset().mockResolvedValue({ items: [
    { key: 'old', jobName: 'orders', jobGroup: 'ods', productionJobType: 'SQL', localJobType: 'SQL' },
    { key: 'new', jobName: 'new-job', jobGroup: 'ods', productionJobType: 'SQL' },
  ] });
  const container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(<QueryClientProvider client={client}><RayFlowMigrationModal open onOpenChange={vi.fn()} onConfigure={vi.fn()} canMigrate /></QueryClientProvider>);
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  client.clear(); document.body.innerHTML = '';
  notifyManager.setScheduler((callback) => setTimeout(callback, 0));
  vi.unstubAllGlobals();
});
async function selectJob(name: string) {
  await act(async () => document.querySelector<HTMLInputElement>(`input[aria-label="选择作业 ${name}"]`)!.click());
}
async function choose(label: string, value: string) {
  await act(async () => {
    const select = document.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

it('shows both strategies and lets existing SQL update without choosing another runtime', async () => {
  expect(document.body.textContent).toContain('仅更新 SQL，保留目标配置');
  expect(document.body.textContent).toContain('覆盖作业 SQL 与配置');
  await selectJob('orders');
  expect(submit().disabled).toBe(false);
  await act(async () => submit().click());
  expect(mocks.importJobs).toHaveBeenCalledWith({ jobNames: ['orders'], existingJobStrategy: 'SQL_ONLY', clusterId: undefined });
});

it('requires a target runtime for a mixed new and existing selection', async () => {
  await selectJob('orders'); await selectJob('new-job');
  expect(submit().disabled).toBe(true);
  await choose('目标运行时', '17');
  await act(async () => submit().click());
  expect(mocks.importJobs).toHaveBeenCalledWith({ jobNames: ['orders', 'new-job'], existingJobStrategy: 'SQL_ONLY', clusterId: 17 });
});

it('sends the overwrite strategy with the chosen runtime', async () => {
  await selectJob('orders');
  await choose('已有作业处理', 'OVERWRITE');
  expect(submit().disabled).toBe(true);
  await choose('目标运行时', '17');
  await act(async () => submit().click());
  expect(mocks.importJobs).toHaveBeenCalledWith({ jobNames: ['orders'], existingJobStrategy: 'OVERWRITE', clusterId: 17 });
});

it('allows viewing source jobs without migration controls', async () => {
  await act(async () => {
    root.render(<QueryClientProvider client={client}><RayFlowMigrationModal open onOpenChange={vi.fn()} onConfigure={vi.fn()} canMigrate={false} /></QueryClientProvider>);
  });
  expect(document.body.textContent).toContain('orders');
  expect(document.body.textContent).toContain('只读查看模式');
  expect(document.body.textContent).not.toContain('迁移选中');
  expect(document.querySelectorAll('input[type="checkbox"]')).toHaveLength(0);
});

it('toggles visible selections and sends more than 100 jobs in separate batches', async () => {
  const jobNames = Array.from({ length: 101 }, (_, index) => `job-${index}`);
  mocks.compare.mockResolvedValue({ items: jobNames.map((jobName) => ({
    key: jobName, jobName, productionJobType: 'SQL', localJobType: 'SQL',
  })) });
  const refresh = Array.from(document.querySelectorAll('button')).find((button) => button.textContent?.includes('刷新'))!;
  await act(async () => refresh.click());
  const selectAll = document.querySelector<HTMLInputElement>('input[aria-label="全选筛选结果中的来源作业"]')!;

  await act(async () => selectAll.click());
  expect(selectAll.checked).toBe(true);
  expect(submit().disabled).toBe(false);
  await act(async () => selectAll.click());
  expect(selectAll.checked).toBe(false);
  expect(submit().disabled).toBe(true);

  await act(async () => selectAll.click());
  await act(async () => submit().click());
  expect(mocks.importJobs).toHaveBeenCalledTimes(2);
  expect(mocks.importJobs.mock.calls.map(([request]) => request.jobNames)).toEqual([
    jobNames.slice(0, 100), jobNames.slice(100),
  ]);
});
