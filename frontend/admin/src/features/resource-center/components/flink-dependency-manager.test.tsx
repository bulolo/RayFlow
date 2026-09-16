// @vitest-environment jsdom
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DependencyManagerContent } from './flink-dependency-manager';
import { getFlinkDependencies, startFlinkDependencyTask, type DependencyOverview } from '@/shared/api';

vi.mock('@/shared/api', () => ({ getFlinkDependencies: vi.fn(), startFlinkDependencyTask: vi.fn() }));
let root: Root;
let client: QueryClient;
const artifact = { id: 'mysql-connector-java', name: 'MySQL JDBC Driver', version: '8.0.27', groupId: 'mysql', loadTarget: 'FLINK_LIB' };
function fixture(): DependencyOverview {
  return { profiles: [{ id: 'flink-2.2.1', flinkVersion: '2.2.1', label: 'Flink 2.2.1', available: true, reason: '', components: [artifact] }],
    components: [{ component: artifact, stored: null, registered: false }], cleanupCandidates: [], latestTask: null, canManage: true };
}
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  notifyManager.setScheduler(queueMicrotasks);
  const container = document.createElement('div'); document.body.append(container);
  root = createRoot(container); client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  vi.mocked(getFlinkDependencies).mockResolvedValue(fixture());
  vi.mocked(startFlinkDependencyTask).mockResolvedValue({ id: 'task', profileId: 'flink-2.2.1', action: 'PREPARE', status: 'QUEUED', items: [] });
});
function queueMicrotasks(callback: () => void) { queueMicrotask(callback); }
afterEach(async () => { await act(async () => root.unmount()); client.clear(); document.body.innerHTML = ''; vi.clearAllMocks(); vi.unstubAllGlobals(); notifyManager.setScheduler((callback) => setTimeout(callback, 0)); });
async function render() { await act(async () => root.render(createElement(QueryClientProvider, { client }, createElement(DependencyManagerContent)))); await vi.waitFor(() => expect(document.body.textContent).toContain('Flink 2.2.1')); }
const button = (label: string) => Array.from(document.querySelectorAll('button')).find((b) => b.textContent === label)!;

it('previews selected artifacts and starts only after confirmation', async () => {
  await render();
  await act(async () => button('准备依赖').click());
  expect(startFlinkDependencyTask).not.toHaveBeenCalled();
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('MySQL JDBC Driver 8.0.27');
  await act(async () => button('开始执行').click());
  await vi.waitFor(() => expect(startFlinkDependencyTask).toHaveBeenCalled());
  expect(vi.mocked(startFlinkDependencyTask).mock.calls[0][0]).toEqual({ profileId: 'flink-2.2.1', action: 'PREPARE', componentIds: ['mysql-connector-java'], artifactIds: undefined });
});
it('disables mutation controls for readers', async () => {
  vi.mocked(getFlinkDependencies).mockResolvedValue({ ...fixture(), canManage: false });
  await render();
  expect(button('准备依赖').disabled).toBe(true);
  expect(button('检查依赖').disabled).toBe(true);
  expect(button('下载').disabled).toBe(true);
  expect(startFlinkDependencyTask).not.toHaveBeenCalled();
});
it('shows durable task errors and retries only failed artifacts', async () => {
  vi.mocked(getFlinkDependencies).mockResolvedValue({ ...fixture(), latestTask: { id: 'old-task', profileId: 'flink-2.2.1', action: 'PREPARE', status: 'FAILED', items: [{ id: artifact.id, name: artifact.name, status: 'FAILED', bytes: 100, message: '官方校验值不匹配' }] } });
  await render();
  expect(document.body.textContent).toContain('官方校验值不匹配');
  await act(async () => button('重试失败项').click());
  await act(async () => button('开始执行').click());
  expect(vi.mocked(startFlinkDependencyTask).mock.calls[0][0].componentIds).toEqual([artifact.id]);
});
it('shows incomplete versions without actionable downloads', async () => {
  vi.mocked(getFlinkDependencies).mockResolvedValue({ ...fixture(), profiles: [{ id: 'flink-2.3.0', flinkVersion: '2.3.0', label: 'Flink 2.3.0', available: false, reason: '官方配套尚不完整', components: [] }], components: [] });
  await act(async () => root.render(createElement(QueryClientProvider, { client }, createElement(DependencyManagerContent))));
  await vi.waitFor(() => expect(document.body.textContent).toContain('官方配套尚不完整'));
  expect(button('准备依赖')).toBeUndefined();
  expect(startFlinkDependencyTask).not.toHaveBeenCalled();
});

it('recognizes existing platform files without claiming they are loaded into Flink', async () => {
  const data = fixture();
  data.components[0].registered = true;
  data.components[0].existing = { id: 7, scope: 'PLATFORM', storageUri: 's3://artifacts/flink-jars/system/mysql.jar', checksum: 'sha256:test', status: 'PRESENT', byteSize: 2500000 };
  vi.mocked(getFlinkDependencies).mockResolvedValue(data);
  await render();
  expect(document.querySelector('tbody')?.textContent).toContain('mysql-connector-java-8.0.27.jar');
  expect(document.querySelector('tbody')?.textContent).toContain('已下载');
  expect(document.querySelector('tbody')?.textContent).toContain('平台内置');
  expect(document.querySelector('tbody')?.textContent).not.toContain('未登记');
  expect(button('登记已就绪依赖').disabled).toBe(true);
  expect(button('重新下载')).toBeDefined();
});

it('requires platform privilege and the complete prepared profile for runtime publication', async () => {
  const data = fixture();
  data.canPublishRuntime = true;
  data.runtimeStatus = 'UNPUBLISHED';
  data.components[0].existing = { id: 7, scope: 'PLATFORM', storageUri: 's3://artifacts/a.jar', checksum: 'sha256:test', status: 'PRESENT', byteSize: 1 };
  vi.mocked(getFlinkDependencies).mockResolvedValue(data);
  await render();
  await act(async () => button('发布运行时依赖').click());
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('不会重启运行中的实例');
  expect(startFlinkDependencyTask).not.toHaveBeenCalled();
  await act(async () => button('开始执行').click());
  expect(vi.mocked(startFlinkDependencyTask).mock.calls[0][0].action).toBe('PUBLISH_RUNTIME');
});
it('does not expose runtime publication to workspace administrators', async () => {
  await render();
  expect(button('发布运行时依赖')).toBeUndefined();
});
