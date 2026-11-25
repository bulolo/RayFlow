// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PlatformRuntimes } from './platform-runtimes';

const mocks = vi.hoisted(() => ({ start: vi.fn(), fetchTask: vi.fn(), info: vi.fn(), success: vi.fn(), error: vi.fn(), refetch: vi.fn() }));
vi.mock('sonner', () => ({ toast: { info: mocks.info, success: mocks.success, error: mocks.error } }));
vi.mock('@/shared/api/use-workspace-flink-runtimes', () => ({
  useWorkspaceFlinkRuntimes: () => ({ data: [{ id: 1, clusterName: '内置测试', clusterScope: 'PLATFORM', jarBaseline: 'RUNTIME_MANAGED', description: '内置运行时', flinkVersion: '2.2.1', status: 'RUNNING' }], refetch: mocks.refetch }),
}));
vi.mock('@/shared/api', () => ({
  ApiError: class extends Error {},
  getFlinkDependencyTask: mocks.fetchTask,
  useCheckFlinkRuntime: () => ({ isPending: false, mutateAsync: vi.fn() }),
}));
vi.mock('@/shared/api/flink-dependencies', () => ({ startFlinkDependencyTask: mocks.start }));

let root: Root;
let client: QueryClient;
const queued = { id: 'restart-1', profileId: 'flink-2.2.x', action: 'RESTART_RUNTIME', status: 'QUEUED', items: [{ id: 'runtime', name: '内置 Flink', status: 'QUEUED', bytes: 0, message: '' }] };
const restartButton = () => document.querySelector<HTMLButtonElement>('button[aria-label="重启内置 Flink"]')!;
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  notifyManager.setScheduler(queueMicrotask);
  Object.values(mocks).forEach(mock => mock.mockReset());
  mocks.start.mockResolvedValue(queued);
  mocks.fetchTask.mockResolvedValue(queued);
  const container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => root.render(<QueryClientProvider client={client}><PlatformRuntimes /></QueryClientProvider>));
});
afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  notifyManager.setScheduler(callback => setTimeout(callback, 0));
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});
async function submit() {
  await act(async () => restartButton().click());
  const confirm = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(button => button.textContent === '确认重启')!;
  await act(async () => confirm.click());
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
}

it('shows queued status rather than success and prevents another restart while pending', async () => {
  await submit();
  expect(mocks.start).toHaveBeenCalledExactlyOnceWith({ profileId: 'flink-2.2.1', action: 'RESTART_RUNTIME' }, expect.anything());
  expect(mocks.success).not.toHaveBeenCalled();
  expect(mocks.info).toHaveBeenCalledWith(expect.stringContaining('已提交'));
  expect(document.body.textContent).toContain('排队中');
  expect(document.querySelector('[aria-label="内置 Flink 重启进度"]')).not.toBeNull();
  expect(document.querySelector('.animate-spin')).not.toBeNull();
  expect(restartButton().disabled).toBe(true);
  expect(mocks.fetchTask).toHaveBeenCalledWith('restart-1', { signal: expect.any(AbortSignal) });
});

it('shows the backend failure reason and allows a new request after completion', async () => {
  await submit();
  await act(async () => { client.setQueryData(['builtin-runtime-restart', queued.id], { ...queued, status: 'FAILED', items: [{ ...queued.items[0], status: 'FAILED', message: '旧容器需升级，未执行重启' }] }); });
  expect(document.body.textContent).toContain('旧容器需升级，未执行重启');
  expect(document.body.textContent).toContain('内置 Flink 重启');
  expect(document.body.textContent).toContain('失败');
  expect(restartButton().disabled).toBe(false);
  expect(mocks.success).not.toHaveBeenCalled();
});

it('only shows ready after the polled task confirms completion', async () => {
  await submit();
  expect(document.body.textContent).not.toContain('重启 · 运行时已就绪');
  await act(async () => { client.setQueryData(['builtin-runtime-restart', queued.id], { ...queued, status: 'SUCCEEDED', items: [{ ...queued.items[0], status: 'SUCCEEDED', message: '清单已核对，作业恢复需另行确认' }] }); });
  expect(document.body.textContent).toContain('内置 Flink 重启');
  expect(document.body.textContent).toContain('运行时已就绪');
  expect(document.body.textContent).toContain('作业恢复需另行确认');
  expect(document.querySelector('[aria-label="内置 Flink 重启进度"]')).toBeNull();
  expect(restartButton().disabled).toBe(false);
  const close = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(button => button.textContent === '关闭')!;
  await act(async () => close.click());
  expect(document.body.textContent).not.toContain('内置 Flink 重启');
  await act(async () => Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(button => button.textContent === '查看最近重启结果')!.click());
  expect(document.body.textContent).toContain('运行时已就绪');
});
