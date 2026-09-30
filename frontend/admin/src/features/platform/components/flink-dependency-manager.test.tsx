// @vitest-environment jsdom
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DependencyManagerContent } from './flink-dependency-manager';
import { getFlinkDependencies, startFlinkDependencyTask, type DependencyOverview } from '@/shared/api/flink-dependencies';

vi.mock('@/shared/api/flink-dependencies', () => ({ getFlinkDependencies: vi.fn(), startFlinkDependencyTask: vi.fn(), saveFlinkDependencyProfile: vi.fn() }));
let root: Root;
let client: QueryClient;
const artifact = { id: 'mysql-connector-java', name: 'MySQL JDBC Driver', version: '8.0.27', groupId: 'mysql', loadTarget: 'FLINK_LIB' };
function fixture(): DependencyOverview {
  return { profiles: [{ id: 'flink-2.2.x', flinkVersion: '2.2.x', minimumFlinkVersion: '2.2.1', label: 'Flink 2.2.x（最低支持 2.2.1）', available: true, reason: '', components: [artifact] }],
    components: [{ component: artifact, stored: null }], cleanupCandidates: [], latestTask: null, canManage: true };
}
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  notifyManager.setScheduler(queueMicrotasks);
  const container = document.createElement('div'); document.body.append(container);
  root = createRoot(container); client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  vi.mocked(getFlinkDependencies).mockResolvedValue(fixture());
  vi.mocked(startFlinkDependencyTask).mockResolvedValue({ id: 'task', profileId: 'flink-2.2.x', action: 'PREPARE', status: 'QUEUED', items: [] });
});
function queueMicrotasks(callback: () => void) { queueMicrotask(callback); }
afterEach(async () => { await act(async () => root.unmount()); client.clear(); document.body.innerHTML = ''; vi.clearAllMocks(); vi.unstubAllGlobals(); notifyManager.setScheduler((callback) => setTimeout(callback, 0)); });
async function render() { await act(async () => root.render(createElement(QueryClientProvider, { client }, createElement(DependencyManagerContent)))); await vi.waitFor(() => expect(document.body.textContent).toContain('Flink 2.2.x')); }
const button = (label: string) => Array.from(document.querySelectorAll('button')).find((b) => b.textContent === label)!;

it('previews selected artifacts and starts only after confirmation', async () => {
  await render();
  await act(async () => button('准备').click());
  expect(startFlinkDependencyTask).not.toHaveBeenCalled();
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('MySQL JDBC Driver');
  expect((document.querySelector('[aria-label="MySQL JDBC Driver 版本"]') as HTMLInputElement)?.value).toBe('8.0.27');
  await act(async () => button('开始执行').click());
  await vi.waitFor(() => expect(startFlinkDependencyTask).toHaveBeenCalled());
  expect(vi.mocked(startFlinkDependencyTask).mock.calls[0][0]).toEqual({ profileId: 'flink-2.2.x', action: 'PREPARE', componentIds: ['mysql-connector-java'], artifactIds: undefined, componentVersions: { 'mysql-connector-java': '8.0.27' } });
});
it('disables mutation controls for readers', async () => {
  vi.mocked(getFlinkDependencies).mockResolvedValue({ ...fixture(), canManage: false });
  await render();
  expect(button('准备').disabled).toBe(true);
  expect(button('检查依赖').disabled).toBe(true);
  expect(button('准备').disabled).toBe(true);
  expect(startFlinkDependencyTask).not.toHaveBeenCalled();
});
it('shows durable task errors and retries only failed artifacts', async () => {
  vi.mocked(getFlinkDependencies).mockResolvedValue({ ...fixture(), latestTask: { id: 'old-task', profileId: 'flink-2.2.x', action: 'PREPARE', status: 'FAILED', items: [{ id: artifact.id, name: artifact.name, status: 'FAILED', bytes: 100, message: '官方校验值不匹配' }] } });
  await render();
  expect(document.body.textContent).toContain('官方校验值不匹配');
  await act(async () => button('重试失败项').click());
  await act(async () => button('开始执行').click());
  expect(vi.mocked(startFlinkDependencyTask).mock.calls[0][0].componentIds).toEqual([artifact.id]);
});
it('shows incomplete versions without actionable downloads', async () => {
  vi.mocked(getFlinkDependencies).mockResolvedValue({ ...fixture(), profiles: [{ id: 'flink-2.3.x', flinkVersion: '2.3.x', minimumFlinkVersion: '2.3.0', label: 'Flink 2.3.x', available: false, reason: '官方配套尚不完整', components: [] }], components: [] });
  await act(async () => root.render(createElement(QueryClientProvider, { client }, createElement(DependencyManagerContent))));
  await vi.waitFor(() => expect(document.body.textContent).toContain('官方配套尚不完整'));
  expect(button('准备')).toBeUndefined();
  expect(startFlinkDependencyTask).not.toHaveBeenCalled();
});

it('recognizes existing platform files and keeps runtime publication separate', async () => {
  const data = fixture();
  data.components[0].existing = { id: 7, scope: 'PLATFORM', storageUri: 's3://artifacts/flink-jars/system/mysql.jar', checksum: 'sha256:test', status: 'PRESENT', byteSize: 2500000 };
  vi.mocked(getFlinkDependencies).mockResolvedValue(data);
  await render();
  expect(document.querySelector('tbody')?.textContent).toContain('mysql-connector-java-8.0.27.jar');
  expect(document.querySelector('tbody')?.textContent).toContain('已下载');
  expect(document.querySelector('tbody')?.textContent).toContain('当前版本待发布');
  expect(button('重新下载')).toBeDefined();
});

it('requires confirmation for selected runtime publication', async () => {
  const data = fixture();
  data.canPublishRuntime = true;
  data.runtimeStatus = 'UNPUBLISHED';
  data.components[0].existing = { id: 7, scope: 'PLATFORM', storageUri: 's3://artifacts/a.jar', checksum: 'sha256:test', status: 'PRESENT', byteSize: 1 };
  vi.mocked(getFlinkDependencies).mockResolvedValue(data);
  await render();
  await act(async () => button('准备并发布').click());
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('不会改写已有作业引用或重启运行中实例');
  expect(startFlinkDependencyTask).not.toHaveBeenCalled();
  await act(async () => button('开始执行').click());
  expect(vi.mocked(startFlinkDependencyTask).mock.calls[0][0].action).toBe('PUBLISH_RUNTIME');
});
it('does not expose runtime publication without platform privilege', async () => {
  await render();
  expect(button('准备并发布')).toBeUndefined();
});

it('publishes only selected pending components and excludes previously published entries', async () => {
  const data = fixture();
  const second = { ...artifact, id: 'new-connector', name: 'New Connector', groupId: 'org.example', version: '1.0.0' };
  data.profiles[0].components.push(second);
  data.components[0].published = true;
  data.components.push({ component: second, stored: null, published: false });
  data.canPublishRuntime = true;
  data.runtimeStatus = 'PUBLISHED';
  vi.mocked(getFlinkDependencies).mockResolvedValue(data);
  await render();
  expect((document.querySelector('[aria-label="选择 MySQL JDBC Driver"]') as HTMLInputElement).checked).toBe(false);
  expect((document.querySelector('[aria-label="选择 New Connector"]') as HTMLInputElement).checked).toBe(true);
  await act(async () => button('准备并发布').click());
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('New Connector');
  expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain('MySQL JDBC Driver');
  await act(async () => button('开始执行').click());
  expect(vi.mocked(startFlinkDependencyTask).mock.calls[0][0]).toMatchObject({
    componentIds: ['new-connector'], componentVersions: { 'new-connector': '1.0.0' }, action: 'PUBLISH_RUNTIME',
  });
});

it('disables publication when every component is already published and none selected', async () => {
  const data = fixture();
  data.components[0].published = true;
  data.canPublishRuntime = true;
  data.runtimeStatus = 'PUBLISHED';
  vi.mocked(getFlinkDependencies).mockResolvedValue(data);
  await render();
  expect(button('准备并发布').disabled).toBe(true);
  await act(async () => (document.querySelector('[aria-label="选择 MySQL JDBC Driver"]') as HTMLInputElement).click());
  expect(button('准备并发布').disabled).toBe(false);
});

it('allows maintaining components in a previously disabled Flink line', async () => {
  const data = fixture();
  data.profiles[0].available = false;
  data.profiles[0].reason = '尚未配置';
  vi.mocked(getFlinkDependencies).mockResolvedValue(data);
  await render();
  await act(async () => button('维护版本与组件').click());
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('启用该版本线的依赖操作');
  await act(async () => button('添加组件').click());
  expect(document.querySelector('[aria-label="组件 2 artifactId"]')).not.toBeNull();
});

it('describes publication without implying old jobs changed dependencies', async () => {
  const data = fixture();
  data.runtimeStatus = 'PUBLISHED';
  data.components[0].published = true;
  data.components[0].publishedVersion = artifact.version;
  data.components[0].publishedUri = 's3://artifacts/flink-runtime/flink-2.2.x/hash/mysql.jar';
  vi.mocked(getFlinkDependencies).mockResolvedValue(data);
  await render();
  const row = document.querySelector('tbody tr');
  expect(row?.querySelectorAll('td')[2]?.textContent).toContain('已发布');
  expect(document.body.textContent).not.toContain('已发布文件可复用');
  expect(document.body.textContent).toContain('不会更改旧作业的附加 JAR 选择');
});
