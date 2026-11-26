// @vitest-environment jsdom
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DependencyManagerContent } from './flink-dependency-manager';
import { deleteFlinkDependencyProfile, getFlinkDependencies, getGetFlinkDependenciesQueryKey, startFlinkDependencyTask, type FlinkDependencyOverview } from '@/shared/api';

vi.mock(import('@/shared/api'), async (importOriginal) => ({
  ...await importOriginal(),
  getFlinkDependencies: vi.fn(),
  startFlinkDependencyTask: vi.fn(),
  createFlinkDependencyProfile: vi.fn(),
  updateFlinkDependencyProfile: vi.fn(),
  deleteFlinkDependencyProfile: vi.fn(),
}));
let root: Root;
let client: QueryClient;
const artifact = { id: 'mysql-connector-java', name: 'MySQL JDBC Driver', version: '8.0.27', groupId: 'mysql', loadTarget: 'FLINK_LIB', purpose: '' };
function fixture(): FlinkDependencyOverview {
  return { profiles: [{ id: 'flink-2.2.x', flinkVersion: '2.2.x', minimumFlinkVersion: '2.2.1', label: 'Flink 2.2.x（最低支持 2.2.1）', available: true, reason: '', components: [artifact] }],
    components: [{ component: artifact, stored: null, published: false }], cleanupCandidates: [],
    latestTask: null, canManage: true, canPublishRuntime: false, runtimeStatus: 'UNPUBLISHED' };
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
  expect(document.querySelector('[aria-label="MySQL JDBC Driver 版本"]')?.textContent).toBe('8.0.27');
  expect(document.querySelector('[role="dialog"] input')).toBeNull();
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
  const progress = document.querySelector('[aria-label="依赖任务进度"]')!;
  expect(document.querySelector('[role="toolbar"]')!.compareDocumentPosition(progress) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(progress.compareDocumentPosition(document.querySelector('table')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  await act(async () => button('重试失败项').click());
  await act(async () => button('开始执行').click());
  expect(vi.mocked(startFlinkDependencyTask).mock.calls[0][0].componentIds).toEqual([artifact.id]);
});
it('keeps built-in runtime restart status on the runtime page', async () => {
  vi.mocked(getFlinkDependencies).mockResolvedValue({ ...fixture(), latestTask: {
    id: 'runtime-restart', profileId: 'flink-2.2.x', action: 'RESTART_RUNTIME', status: 'RUNNING',
    items: [{ id: 'runtime', name: '内置 Flink', status: 'RUNNING', bytes: 0, message: '正在检查运行时' }],
  } });
  await render();
  expect(document.querySelector('[aria-label="依赖任务进度"]')).toBeNull();
  expect(document.body.textContent).not.toContain('内置 Flink 重启');
  expect(button('检查依赖').disabled).toBe(true);
});
it('guides users to built-in runtime restart after publishing its startup manifest', async () => {
  vi.mocked(getFlinkDependencies).mockResolvedValue({ ...fixture(), runtimeStatus: 'PUBLISHED', latestTask: {
    id: 'runtime-publish', profileId: 'flink-2.2.x', action: 'PUBLISH_RUNTIME', status: 'SUCCEEDED',
    items: [{ id: artifact.id, name: artifact.name, status: 'SUCCEEDED', bytes: 0, message: '已发布' }],
  } });
  const onOpenRuntimes = vi.fn();
  function TestPage() { return <DependencyManagerContent onOpenRuntimes={onOpenRuntimes} />; }
  await act(async () => root.render(createElement(QueryClientProvider, { client }, createElement(TestPage))));
  await vi.waitFor(() => expect(document.querySelector('[aria-label="内置运行时重启提示"]')).not.toBeNull());
  expect(document.querySelector('[aria-label="内置运行时重启提示"]')?.textContent).toContain('当前内置 Flink 不会自动加载新清单');
  await act(async () => button('前往内置运行时').click());
  expect(onOpenRuntimes).toHaveBeenCalledOnce();
});
it('does not suggest a runtime restart when publication only reused the unchanged manifest', async () => {
  vi.mocked(getFlinkDependencies).mockResolvedValue({ ...fixture(), runtimeStatus: 'PUBLISHED', latestTask: {
    id: 'runtime-publish-noop', profileId: 'flink-2.2.x', action: 'PUBLISH_RUNTIME', status: 'SUCCEEDED',
    items: [{ id: artifact.id, name: artifact.name, status: 'SUCCEEDED', bytes: 0, message: '复用已发布版本，无需重新下载或发布副本' }],
  } });
  await render();
  expect(document.querySelector('[aria-label="内置运行时重启提示"]')).toBeNull();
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
  expect(document.querySelector('tbody')?.textContent).toContain('待发布');
  expect(button('重新下载')).toBeDefined();
});

it('requires confirmation for selected resource publication', async () => {
  const data = fixture();
  data.canPublishRuntime = true;
  data.runtimeStatus = 'UNPUBLISHED';
  data.components[0].existing = { id: 7, scope: 'PLATFORM', storageUri: 's3://artifacts/a.jar', checksum: 'sha256:test', status: 'PRESENT', byteSize: 1 };
  vi.mocked(getFlinkDependencies).mockResolvedValue(data);
  await render();
  expect(button('发布到资源中心').disabled).toBe(true);
  await act(async () => (document.querySelector('[aria-label="选择 MySQL JDBC Driver"]') as HTMLInputElement).click());
  await act(async () => button('发布到资源中心').click());
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('不会替换旧作业引用');
  expect(startFlinkDependencyTask).not.toHaveBeenCalled();
  await act(async () => button('开始执行').click());
  expect(vi.mocked(startFlinkDependencyTask).mock.calls[0][0].action).toBe('PUBLISH');
});
it('does not expose runtime publication without platform privilege', async () => {
  await render();
  expect(button('发布内置运行时启动清单')).toBeUndefined();
});

it('publishes only selected pending components and excludes previously published entries', async () => {
  const data = fixture();
  const second = { ...artifact, id: 'new-connector', name: 'New Connector', groupId: 'org.example', version: '1.0.0' };
  data.profiles[0].components.push(second);
  data.components[0].published = true;
  data.components[0].resourceId = 7;
  data.components.push({ component: second, stored: null, published: false });
  data.canPublishRuntime = true;
  data.runtimeStatus = 'PUBLISHED';
  vi.mocked(getFlinkDependencies).mockResolvedValue(data);
  await render();
  expect((document.querySelector('[aria-label="选择 MySQL JDBC Driver"]') as HTMLInputElement).checked).toBe(false);
  expect((document.querySelector('[aria-label="选择 New Connector"]') as HTMLInputElement).checked).toBe(false);
  await act(async () => button('选择未登记项').click());
  await act(async () => button('发布到资源中心').click());
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('New Connector');
  expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain('MySQL JDBC Driver');
  await act(async () => button('开始执行').click());
  expect(vi.mocked(startFlinkDependencyTask).mock.calls[0][0]).toMatchObject({
    componentIds: ['new-connector'], componentVersions: { 'new-connector': '1.0.0' }, action: 'PUBLISH',
  });
});

it('disables publication when every component is already published and none selected', async () => {
  const data = fixture();
  data.components[0].published = true;
  data.components[0].resourceId = 7;
  data.canPublishRuntime = true;
  data.runtimeStatus = 'PUBLISHED';
  vi.mocked(getFlinkDependencies).mockResolvedValue(data);
  await render();
  expect(button('发布到资源中心').disabled).toBe(true);
  await act(async () => (document.querySelector('[aria-label="选择 MySQL JDBC Driver"]') as HTMLInputElement).click());
  expect(button('发布到资源中心').disabled).toBe(false);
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
  const newArtifactId = document.querySelector('[aria-label="组件 1 artifactId"]') as HTMLInputElement;
  expect(newArtifactId.value).toBe('');
  expect(document.activeElement).toBe(document.querySelector('[aria-label="组件 1 名称"]'));
});

it('describes publication without implying old jobs changed dependencies', async () => {
  const data = fixture();
  data.runtimeStatus = 'PUBLISHED';
  data.components[0].published = true;
  data.components[0].resourceId = 7;
  data.components[0].publishedVersion = artifact.version;
  data.components[0].publishedUri = 's3://artifacts/flink-runtime/flink-2.2.x/hash/mysql.jar';
  vi.mocked(getFlinkDependencies).mockResolvedValue(data);
  await render();
  const row = document.querySelector('tbody tr');
  expect(row?.textContent).toContain('已登记资源');
  expect(document.body.textContent).not.toContain('已发布文件可复用');
  expect(document.body.textContent).toContain('发布不会自动替换依赖');
});

it('allows publishing a subset to resource center before any runtime manifest exists', async () => {
  const data = fixture();
  const second = { ...artifact, id: 'other', name: 'Other' };
  data.profiles[0].components.push(second);
  data.components.push({ component: second, stored: null, published: false });
  data.runtimeStatus = 'UNPUBLISHED';
  vi.mocked(getFlinkDependencies).mockResolvedValue(data);
  await render();
  await act(async () => (document.querySelector('[aria-label="选择 MySQL JDBC Driver"]') as HTMLInputElement).click());
  await act(async () => button('发布到资源中心').click());
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('本次仅处理 1 个已选组件');
  expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain('Other');
  await act(async () => button('开始执行').click());
  expect(vi.mocked(startFlinkDependencyTask).mock.calls[0][0]).toMatchObject({ action: 'PUBLISH', componentIds: [artifact.id] });
});

it('keeps first runtime publication complete while resource publication is independent', async () => {
  const data = fixture();
  const second = { ...artifact, id: 'other', name: 'Other' };
  data.profiles[0].components.push(second);
  data.components.push({ component: second, stored: null, published: false });
  data.runtimeStatus = 'UNPUBLISHED';
  data.canPublishRuntime = true;
  vi.mocked(getFlinkDependencies).mockResolvedValue(data);
  await render();
  await act(async () => (document.querySelector('[aria-label="选择 MySQL JDBC Driver"]') as HTMLInputElement).click());
  await act(async () => button('发布内置运行时启动清单').click());
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(startFlinkDependencyTask).not.toHaveBeenCalled();
  await act(async () => (document.querySelector('[aria-label="选择 Other"]') as HTMLInputElement).click());
  expect(document.querySelector('[aria-label="内置运行时使用说明"]')).toBeNull();
  await act(async () => button('发布内置运行时启动清单').click());
  expect(document.querySelector('[role="dialog"] [aria-label="内置运行时使用说明"]')?.textContent).toContain('内置运行时启动清单：未发布');
  await act(async () => button('开始执行').click());
  expect(vi.mocked(startFlinkDependencyTask).mock.calls[0][0]).toMatchObject({ action: 'PUBLISH_RUNTIME', componentIds: [artifact.id, 'other'] });
});

it('shows existing resource ID before publishing and explains reuse in the confirmation', async () => {
  const data = fixture();
  data.components[0].resourceId = 123;
  data.components[0].resourceUri = 's3://artifacts/original.jar';
  data.canPublishRuntime = true;
  vi.mocked(getFlinkDependencies).mockResolvedValue(data);
  await render();
  expect(document.querySelector('tbody')?.textContent).toContain('已在资源中心 · #123');
  expect(document.querySelector('tbody')?.textContent).toContain('s3://artifacts/original.jar');
  const toolbar = document.querySelector('[role="toolbar"][aria-label="所选依赖操作"]');
  expect(toolbar?.contains(button('发布到资源中心'))).toBe(true);
  expect(toolbar?.contains(button('发布内置运行时启动清单'))).toBe(true);
  expect(button('发布到资源中心').disabled).toBe(true);
  await act(async () => (document.querySelector('[aria-label="选择 MySQL JDBC Driver"]') as HTMLInputElement).click());
  await act(async () => button('发布到资源中心').click());
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('已在资源中心 #123：校验后复用原 ID 和地址');
  expect(document.querySelector('[aria-label="MySQL JDBC Driver 版本"]')?.textContent).toBe('8.0.27');
  expect(document.querySelector('[role="dialog"] input')).toBeNull();
});

it('checks only selected components immediately without another confirmation dialog', async () => {
  const data = fixture();
  const second = { ...artifact, id: 'other', name: 'Other' };
  data.profiles[0].components.push(second);
  data.components.push({ component: second, stored: null, published: false });
  vi.mocked(getFlinkDependencies).mockResolvedValue(data);
  await render();
  expect(button('检查依赖').disabled).toBe(true);
  await act(async () => (document.querySelector('[aria-label="选择 MySQL JDBC Driver"]') as HTMLInputElement).click());
  await act(async () => button('检查依赖').click());
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(vi.mocked(startFlinkDependencyTask).mock.calls[0][0]).toMatchObject({ action: 'CHECK', componentIds: [artifact.id] });
});

it('closes terminal results, reopens them, and shows new running tasks automatically', async () => {
  const data = fixture();
  data.latestTask = { id: 'done', profileId: 'flink-2.2.x', action: 'CHECK', status: 'SUCCEEDED', items: [{ id: artifact.id, name: artifact.name, status: 'SUCCEEDED', bytes: 100, message: '校验通过' }] };
  vi.mocked(getFlinkDependencies).mockResolvedValue(data);
  await render();
  expect(document.querySelector('[aria-label="依赖任务进度"]')).not.toBeNull();
  await act(async () => (document.querySelector('[aria-label="关闭任务结果"]') as HTMLButtonElement).click());
  expect(document.querySelector('[aria-label="依赖任务进度"]')).toBeNull();
  await act(async () => button('查看最近结果').click());
  expect(document.querySelector('[aria-label="依赖任务进度"]')).not.toBeNull();
  await act(async () => (document.querySelector('[aria-label="关闭任务结果"]') as HTMLButtonElement).click());
  vi.mocked(getFlinkDependencies).mockResolvedValue({ ...data, latestTask: { ...data.latestTask!, id: 'new', status: 'RUNNING' } });
  await act(async () => { await client.invalidateQueries({ queryKey: getGetFlinkDependenciesQueryKey() }); });
  expect(document.querySelector('[aria-label="依赖任务进度"]')).not.toBeNull();
  expect(document.querySelector('[aria-label="关闭任务结果"]')).toBeNull();
});


it('protects preset lines from deletion while allowing deactivation', async () => {
  await render();
  await act(async () => button('维护版本与组件').click());
  expect(button('删除版本线').disabled).toBe(true);
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('预置版本线不能删除');
  expect(deleteFlinkDependencyProfile).not.toHaveBeenCalled();
});

it('requires confirmation before deleting an unused custom line', async () => {
  const data = fixture();
  data.profiles[0] = { ...data.profiles[0], id: 'flink-2.4.x', flinkVersion: '2.4.x', minimumFlinkVersion: '2.4.0', label: 'Flink 2.4.x' };
  vi.mocked(getFlinkDependencies).mockResolvedValue(data);
  vi.mocked(deleteFlinkDependencyProfile).mockResolvedValue(null);
  await act(async () => root.render(createElement(QueryClientProvider, { client }, createElement(DependencyManagerContent))));
  await vi.waitFor(() => expect(document.body.textContent).toContain('Flink 2.4.x'));
  await act(async () => button('维护版本与组件').click());
  await act(async () => button('删除版本线').click());
  expect(deleteFlinkDependencyProfile).not.toHaveBeenCalled();
  expect(document.body.textContent).toContain('已有历史记录时会拒绝删除');
  await act(async () => button('确认删除').click());
  expect(deleteFlinkDependencyProfile).toHaveBeenCalledWith('flink-2.4.x');
});

it('shows interrupted items as stopped and retries only unfinished components', async () => {
  vi.mocked(getFlinkDependencies).mockResolvedValue({ ...fixture(), latestTask: {
    id: 'interrupted-task', profileId: 'flink-2.2.x', action: 'PUBLISH', status: 'INTERRUPTED', items: [
      { id: artifact.id, name: artifact.name, status: 'RUNNING', bytes: 0, message: '' },
      { id: 'finished-component', name: '已完成组件', status: 'SUCCEEDED', bytes: 0, message: '' },
    ],
  } });
  await render();
  const progress = document.querySelector('[aria-label="依赖任务进度"]')!;
  expect(progress.textContent).not.toContain('处理中');
  expect(progress.textContent).toContain('任务中断');
  await act(async () => button('重试未完成项').click());
  await act(async () => button('开始执行').click());
  expect(vi.mocked(startFlinkDependencyTask).mock.calls[0][0].componentIds).toEqual([artifact.id]);
});

it('previews published versions and S3 paths, with unselected entries explicitly retained', async () => {
  const data = fixture(); data.runtimeStatus = 'PUBLISHED'; data.canPublishRuntime = true;
  data.components[0] = { component: artifact, stored: null, published: true, publishedVersion: artifact.version, publishedUri: 's3://artifacts/runtime/mysql.jar' };
  for (const [id, publishedVersion] of [['changed', '1.0'], ['new', undefined], ['retained', '3.0']]) {
    const component = { ...artifact, id: id!, name: id!, version: '2.0' };
    data.components.push({ component, stored: null, published: false, publishedVersion, publishedUri: publishedVersion ? `s3://artifacts/runtime/${id}.jar` : undefined });
  }
  vi.mocked(getFlinkDependencies).mockResolvedValue(data);
  await render();
  for (const name of [artifact.name, 'changed', 'new']) {
    await act(async () => (document.querySelector(`[aria-label="选择 ${name}"]`) as HTMLInputElement).click());
  }
  await act(async () => button('发布内置运行时启动清单').click());
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain('当前版本已发布');
  expect(dialog.textContent).toContain('已发布其他版本');
  expect(dialog.textContent).toContain('尚未发布');
  expect(dialog.textContent).toContain('s3://artifacts/runtime/mysql.jar');
  expect(dialog.textContent).toContain('s3://artifacts/runtime/changed.jar');
  const retained = dialog.querySelector('[aria-label="本次保留的已发布组件"]')!;
  expect(retained.textContent).toContain('retained');
  expect(retained.textContent).toContain('3.0');
  expect(retained.querySelector('thead')?.textContent).toContain('用途');
  expect(retained.querySelector('details')?.hasAttribute('open')).toBe(false);
  expect(retained.textContent).toContain('保留，不更新');
  expect(retained.textContent).toContain('本次保留 1 项');
  expect(startFlinkDependencyTask).not.toHaveBeenCalled();
});

it('retries every originally selected runtime component after interrupted manifest publication', async () => {
  const data = fixture(); data.runtimeStatus = 'PUBLISHED'; data.canPublishRuntime = true;
  const other = { ...artifact, id: 'other', name: 'Other' };
  data.components.push({ component: other, stored: null, published: false });
  data.latestTask = { id: 'interrupted-runtime', profileId: 'flink-2.2.x', action: 'PUBLISH_RUNTIME', status: 'INTERRUPTED', items: [
    { id: artifact.id, name: artifact.name, status: 'SUCCEEDED', bytes: 0, message: '' },
    { id: other.id, name: other.name, status: 'RUNNING', bytes: 0, message: '' },
  ] };
  vi.mocked(getFlinkDependencies).mockResolvedValue(data);
  await render();
  await act(async () => button('重试未完成项').click());
  await act(async () => button('开始执行').click());
  expect(vi.mocked(startFlinkDependencyTask).mock.calls[0][0].componentIds).toEqual([artifact.id, other.id]);
});
