'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, RefreshCw } from 'lucide-react';
import { toast } from '@/lib/toast';
import { Badge, Button, SelectField, Tooltip } from '@/components/ui';
import { type DependencyAction, type DependencyProfile, type DependencyTaskRequest, getFlinkDependencies, startFlinkDependencyTask } from '@/shared/api/flink-dependencies';
import { FlinkDependencyProfileEditor } from './flink-dependency-profile-editor';
import { getErrorMessage } from '@/lib/error-message';
import { dependencyActionLabels as actionLabel, FlinkDependencyActionDialog, type DependencyActionPreview } from './flink-dependency-action-dialog';


const statusLabel: Record<string, string> = { QUEUED: '等待中', RUNNING: '处理中', SUCCEEDED: '完成', FAILED: '失败', INTERRUPTED: '任务中断', READY: '已就绪', CORRUPT: '文件损坏', MISSING: '文件缺失', PRESENT: '已下载', UNAVAILABLE: '存储不可访问' };
const active = (status?: string) => status === 'QUEUED' || status === 'RUNNING';
const sizeLabel = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

type DependencyManagerContentProps = { onOpenRuntimes?: () => void };

export function DependencyManagerContent(props: DependencyManagerContentProps = {}) {
  const { onOpenRuntimes } = props;
  const cache = useQueryClient();
  const [profileId, setProfileId] = useState<string>();
  const [hiddenTaskId, setHiddenTaskId] = useState<string | null>(null);
  const [editor, setEditor] = useState<{ profile: DependencyProfile; create: boolean } | null>(null);
  const [selection, setSelection] = useState<string[]>([]);
  const [pending, setPending] = useState<DependencyActionPreview | null>(null);
  const query = useQuery({
    queryKey: ['platform-flink-dependencies', profileId],
    queryFn: ({ signal }) => getFlinkDependencies(profileId, signal),
    refetchInterval: (q) => active(q.state.data?.latestTask?.status) ? 2000 : 15000,
  });
  const mutation = useMutation({
    mutationFn: startFlinkDependencyTask,
    onSuccess: async () => {
      setPending(null);
      setSelection([]);
      setHiddenTaskId(null);
      toast.success('任务已创建，进度显示在操作栏下方');
      await cache.invalidateQueries({ queryKey: ['platform-flink-dependencies'] });
    },
    onError: (error) => toast.error(getErrorMessage(error, '创建任务失败')),
  });
  const lastTaskId = query.data?.latestTask?.id;
  const lastTaskStatus = query.data?.latestTask?.status;
  const lastTaskAction = query.data?.latestTask?.action;
  useEffect(() => {
    if (lastTaskAction === 'PUBLISH' && lastTaskStatus && !active(lastTaskStatus)) {
      void cache.invalidateQueries({ predicate: (q) => q.queryKey.some((key) => typeof key === 'string' && key.includes('/api/flink/jar-resources')) });
    }
  }, [cache, lastTaskId, lastTaskStatus, lastTaskAction]);
  if (query.isPending) return <p className="py-8 text-sm text-muted-foreground">正在读取依赖清单…</p>;
  if (query.isError) return <div role="alert"><p className="text-sm text-rose-600">{getErrorMessage(query.error, '依赖清单加载失败')}</p><Button className="mt-3" onClick={() => void query.refetch()}>重新加载</Button></div>;
  const data = query.data;
  const profile = data.profiles.find((p) => p.id === profileId) ?? data.profiles[0];
  const selected = selection.filter((id) => data.components.some((row) => row.component.id === id));
  const latestTask = data.latestTask;
  // Runtime restarts are initiated and reported from the Built-in Runtime page.
  // Keep the shared platform task lock, but don't duplicate that result here.
  const task = latestTask?.action === 'RESTART_RUNTIME' ? null : latestTask;
  const busy = active(latestTask?.status) || mutation.isPending;
  const runtimeManifestChanged = task?.action === 'PUBLISH_RUNTIME'
    && task.items.some((item) => !item.message.startsWith('复用已发布版本，无需重新下载或发布副本'));
  const disabled = busy || !data.canManage || !profile?.available;
  const failedCount = task?.items.filter((item) => item.status === 'FAILED').length ?? 0;
  const completed = task?.items.filter((item) => item.status === 'SUCCEEDED' || item.status === 'FAILED').length ?? 0;
  const isComponentAction = pending !== null && pending.request.action !== 'CLEANUP' && pending.request.action !== 'RESTART_RUNTIME';
  const versionsValid = !pending || !isComponentAction || Object.entries(pending.versions).every(([id, version]) => data.components.some((row) => row.component.id === id && row.component.version === version));
  function propose(action: DependencyAction, ids = selected) {
    if (!profile) return;
    const filtered = data.components.filter((row) => ids.includes(row.component.id));
    if (action !== 'CLEANUP' && action !== 'RESTART_RUNTIME' && !filtered.length) { toast.info('请先选择可操作的组件'); return; }
    if (action === 'PUBLISH_RUNTIME' && data.runtimeStatus === 'UNPUBLISHED' && filtered.length !== data.components.length) { toast.info('首次发布请勾选全部组件，建立完整清单；后续可以只发布需要更新的组件'); return; }
    const versions = Object.fromEntries(filtered.map((row) => [row.component.id, row.component.version]));
    const request: DependencyTaskRequest = { profileId: profile.id, action, componentIds: filtered.map((row) => row.component.id), artifactIds: action === 'CLEANUP' ? data.cleanupCandidates.map((row) => row.id) : undefined,
      componentVersions: action === 'CLEANUP' || action === 'RESTART_RUNTIME' ? undefined : versions };
    if (action === 'CHECK') { mutation.mutate(request); return; }
    setPending({ request, versions,
      names: action === 'CLEANUP' ? data.cleanupCandidates.map((row) => `${row.componentId} ${row.version} · ${sizeLabel(row.byteSize)}`) : filtered.map((row) => `${row.component.name} ${row.component.version}`) });
  }
  const taskPanel = task && task.id !== hiddenTaskId ? <section className="rounded-xl border border-border bg-slate-50/70 p-4" aria-label="依赖任务进度" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">{actionLabel[task.action]} · {task.profileId.replace('flink-', 'Flink ')}</h3><Badge tone={task.status === 'FAILED' ? 'danger' : task.status === 'SUCCEEDED' ? 'success' : 'info'}>{statusLabel[task.status] ?? task.status} · 已处理 {completed}/{task.items.length}{failedCount ? ` · ${failedCount} 项失败` : ''}</Badge>{!active(task.status) ? <Button size="sm" variant="ghost" title="关闭任务结果" onClick={() => setHiddenTaskId(task.id)}>关闭</Button> : null}</div>
      {active(task.status) ? <progress aria-label="任务完成进度" className="mt-3 h-1.5 w-full accent-primary" value={completed} max={Math.max(1, task.items.length)} /> : null}
      {task.action === 'PUBLISH_RUNTIME' && task.status === 'SUCCEEDED' && runtimeManifestChanged ? <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-950" aria-label="内置运行时重启提示">
        <p>启动清单已发布。当前内置 Flink 不会自动加载新清单；如需立即应用，请前往“内置运行时”执行重启。</p>
        {onOpenRuntimes ? <Button size="sm" variant="secondary" onClick={onOpenRuntimes}>前往内置运行时</Button> : null}
      </div> : null}
      {task.status === 'INTERRUPTED' ? <p className="mt-2 text-sm text-amber-700">任务因服务中断而停止，请重新发起。已准备文件会保留。</p> : null}
      <details className="mt-2 text-xs" open={active(task.status) || failedCount > 0}><summary className="cursor-pointer text-muted-foreground">查看 {task.items.length} 项执行明细</summary><ul className="mt-3 max-h-40 space-y-2 overflow-y-auto text-xs">{task.items.map((item) => <li key={item.id} className="flex flex-wrap justify-between gap-2"><span>{item.name}</span><span className={item.status === 'FAILED' ? 'text-rose-600' : 'text-muted-foreground'}>{statusLabel[task.status === 'INTERRUPTED' && active(item.status) ? 'INTERRUPTED' : item.status] ?? item.status}{item.status === 'RUNNING' && item.bytes > 0 ? ` · ${sizeLabel(item.bytes)}` : ''}{item.message ? ` · ${item.message}` : ''}</span></li>)}</ul></details>
      {!busy && (task.status === 'FAILED' || task.status === 'INTERRUPTED') && task.profileId === profile?.id && task.action !== 'CLEANUP' ? <Button className="mt-3" size="sm" disabled={!data.canManage} onClick={() => propose(task.action, task.items.filter((i) => task.action === 'PUBLISH_RUNTIME' || i.status !== 'SUCCEEDED').map((i) => i.id))}>{task.status === 'INTERRUPTED' ? '重试未完成项' : '重试失败项'}</Button> : null}
    </section> : null;
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-slate-50/60 p-4">
      <div className="min-w-64"><SelectField label="Flink 版本" value={profile?.id ?? ''} options={data.profiles.map((p) => ({ value: p.id, label: p.available ? p.label : `${p.label} · 未启用` }))} onValueChange={(value) => { setProfileId(value); setSelection([]); }} />{profile ? <p className="mt-2 text-xs text-muted-foreground">最低支持 Flink {profile.minimumFlinkVersion}</p> : null}</div>
      <div className="flex flex-wrap gap-2">
        {data.canManage ? <>
          <Button size="sm" disabled={busy} onClick={() => setEditor({ create: true, profile: { id: '', flinkVersion: '', minimumFlinkVersion: '', label: '', available: true, reason: '', components: [] } })}>新增版本线</Button>
          <Button size="sm" disabled={busy || !profile} onClick={() => { if (profile) setEditor({ create: false, profile: { ...profile, components: data.components.map((row) => row.component) } }); }}>维护版本与组件</Button>
        </> : null}
      <Button size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}><RefreshCw className="h-4 w-4" />刷新</Button></div>
    </div>
    {profile?.available && profile.reason ? <p className="rounded-lg border bg-muted/30 px-4 py-3 text-xs leading-5 text-muted-foreground">{profile.reason}</p> : null}
    {!profile?.available ? <p className="rounded-lg bg-amber-50 p-4 text-sm text-amber-800">{profile?.reason}</p> : <>
      {!data.canManage ? <p className="text-sm text-amber-700">仅平台管理员可执行依赖管理操作。</p> : null}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-slate-50 p-3" role="toolbar" aria-label="所选依赖操作">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" disabled={disabled} onClick={() => setSelection(data.components.filter((row) => !row.resourceId).map((row) => row.component.id))}>选择未登记项</Button>
          <Button size="sm" variant="ghost" disabled={disabled || !selected.length} onClick={() => setSelection([])}>清空选择</Button>
          <span className="text-xs font-medium">已选 {selected.length} / {data.components.length} 项</span>
          {task && task.id === hiddenTaskId ? <Button size="sm" variant="ghost" onClick={() => setHiddenTaskId(null)}>查看最近结果</Button> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" disabled={disabled || !selected.length} onClick={() => propose('CHECK')}>检查依赖</Button>
          {data.canPublishRuntime ? <Button size="sm" variant="secondary" disabled={disabled || !selected.length} onClick={() => propose('PUBLISH_RUNTIME')}>发布内置运行时启动清单</Button> : null}
          {data.canManage ? <Button size="sm" variant="primary" disabled={disabled || !selected.length} onClick={() => propose('PUBLISH')}>发布到资源中心</Button> : null}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">默认不勾选组件；仅处理勾选项。资源中心已登记 {data.components.filter((row) => row.resourceId).length} / {data.components.length} 项，相同文件复用原 ID 和地址。</p>
      {taskPanel}
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full min-w-[760px] table-fixed text-left text-sm">
          <colgroup><col className="w-10" /><col /><col className="w-24" /><col className="w-36" /><col className="w-28" /><col className="w-24" /></colgroup>
          <thead className="bg-slate-50 text-xs text-muted-foreground"><tr>
            <th className="p-3"><input type="checkbox" className="accent-primary" aria-label="选择全部依赖" checked={selected.length === data.components.length && selected.length > 0} onChange={(e) => setSelection(e.target.checked ? data.components.map((r) => r.component.id) : [])} /></th>
            <th className="px-3 py-3 font-medium">组件 / 配置版本</th><th className="px-3 py-3 font-medium">文件状态</th><th className="px-3 py-3 font-medium">资源中心</th><th className="px-3 py-3 font-medium">内置运行时启动清单</th><th className="px-3 py-3 font-medium">文件操作</th>
          </tr></thead>
          <tbody className="divide-y divide-border-subtle">{data.components.map((row) => {
            const uri = row.resourceUri ?? row.stored?.storageUri ?? row.existing?.storageUri ?? row.publishedUri;
            const ready = row.stored?.status === 'READY' || (!row.stored && row.existing?.status === 'PRESENT');
            return <tr key={row.component.id} className={selected.includes(row.component.id) ? 'bg-blue-50/40' : 'hover:bg-slate-50/60'}>
              <td className="p-3 align-top"><input type="checkbox" className="mt-1 accent-primary" aria-label={`选择 ${row.component.name}`} checked={selected.includes(row.component.id)} onChange={(e) => setSelection(e.target.checked ? [...selected, row.component.id] : selected.filter((id) => id !== row.component.id))} /></td>
              <th scope="row" className="min-w-0 px-3 py-3 font-normal">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="font-semibold text-foreground">{row.component.name}</span><span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-600">{row.component.version}</span></div>
                <Tooltip asChild content={`${row.component.id}-${row.component.version}.jar`}><p className="mt-1 truncate font-mono text-[11px] text-muted-foreground">{row.component.id}-{row.component.version}.jar</p></Tooltip>
                {uri ? <div className="mt-1 flex min-w-0 items-center gap-1"><Tooltip asChild content={uri}><span className="truncate font-mono text-[11px] text-muted-foreground">{uri}</span></Tooltip><Button size="icon" variant="ghost" className="h-6 w-6 shrink-0" title={`复制 ${row.component.name} S3 路径`} onClick={() => { void navigator.clipboard.writeText(uri).then(() => toast.success('S3 路径已复制')).catch(() => toast.error('复制失败，请从路径文本复制')); }}><Copy className="h-3 w-3" /></Button></div> : <p className="mt-1 text-[11px] text-muted-foreground">尚未存储</p>}
              </th>
              <td className="px-3 py-3 align-top"><Badge className="whitespace-nowrap" tone={ready ? 'success' : row.stored?.status === 'CORRUPT' ? 'danger' : 'neutral'}>{statusLabel[row.stored?.status ?? row.existing?.status ?? ''] ?? (row.resourceId ? '已登记资源' : row.published ? '有运行时副本' : '未准备')}</Badge>{row.stored || row.existing?.status === 'PRESENT' ? <p className="mt-2 text-xs text-muted-foreground">{sizeLabel(row.stored?.byteSize ?? row.existing?.byteSize ?? 0)}</p> : null}</td>
              <td className="px-3 py-3 align-top text-xs leading-5 text-muted-foreground">{row.resourceId ? `已在资源中心 · #${row.resourceId}` : '未在资源中心'}</td>
              <td className="px-3 py-3 align-top text-xs text-muted-foreground"><Badge tone={row.published ? 'success' : 'neutral'}>{row.published ? '已发布' : data.runtimeStatus === 'UNAVAILABLE' ? '状态不可用' : '待发布'}</Badge>{!row.published && row.publishedVersion ? <p className="mt-2 font-mono text-[11px]">已发布 {row.publishedVersion}</p> : null}</td>
              <td className="px-2 py-2 align-top"><Button size="sm" variant="ghost" className="whitespace-nowrap px-2" disabled={disabled} onClick={() => propose(row.stored || row.existing ? 'REDOWNLOAD' : 'PREPARE', [row.component.id])}>{row.stored || row.existing ? '重新下载' : '准备'}</Button></td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">已就绪表示文件准备完成；“已在资源中心”仅表示已有资源记录，文件完整性需检查；内置运行时启动清单供内置 Flink 启动时加载依赖，已发布不代表当前实例已加载。发布不会自动替换依赖；升级组件时由你主动调整作业引用。</p>
      <details className="rounded-lg border border-border p-3 text-sm">
        <summary className="cursor-pointer font-medium">下载文件维护</summary>
        <p className="mt-2 text-xs leading-5 text-muted-foreground">只清理本页面下载、且已不再需要并无引用的旧文件。资源中心 JAR、服务器原本地 JAR 和已发布副本都会保留。</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={disabled || !data.cleanupCandidates.length} onClick={() => propose('CLEANUP')}>清理未引用旧下载文件（{data.cleanupCandidates.length}）</Button>
          {!data.cleanupCandidates.length ? <span className="text-xs text-muted-foreground">当前没有符合清理条件的旧下载文件。</span> : null}
        </div>
      </details>
    </>}
    {!profile?.available ? <>{taskPanel}{task && task.id === hiddenTaskId ? <Button size="sm" variant="ghost" onClick={() => setHiddenTaskId(null)}>查看最近结果</Button> : null}</> : null}
    {editor ? <FlinkDependencyProfileEditor initial={editor.profile} create={editor.create} onClose={() => setEditor(null)} onSaved={async (saved) => {
      setProfileId(saved.id); setSelection([]);
      await cache.invalidateQueries({ queryKey: ['platform-flink-dependencies'] });
    }} onDeleted={async () => { setProfileId(undefined); setSelection([]); await cache.invalidateQueries({ queryKey: ['platform-flink-dependencies'] }); }} /> : null}
    <FlinkDependencyActionDialog pending={pending} components={data.components} runtimeStatus={data.runtimeStatus}
      versionsValid={versionsValid} loading={mutation.isPending} onClose={() => setPending(null)} onConfirm={(request) => mutation.mutate(request)} />
  </div>;
}
