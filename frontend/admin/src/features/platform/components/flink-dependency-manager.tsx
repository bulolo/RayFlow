'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Badge, Button, ConfirmModal, SelectField } from '@/components/ui';
import { type DependencyAction, type DependencyProfile, type DependencyTaskRequest, getFlinkDependencies, startFlinkDependencyTask } from '@/shared/api/flink-dependencies';
import { FlinkDependencyProfileEditor } from './flink-dependency-profile-editor';
import { getErrorMessage } from '@/lib/error-message';

const actionLabel: Record<DependencyAction, string> = { PREPARE: '准备依赖', CHECK: '检查依赖', REDOWNLOAD: '重新下载', CLEANUP: '清理旧下载包', PUBLISH_RUNTIME: '准备并发布运行时依赖', RESTART_RUNTIME: '重启内置 Flink' };
const statusLabel: Record<string, string> = { QUEUED: '等待中', RUNNING: '处理中', SUCCEEDED: '完成', FAILED: '失败', INTERRUPTED: '任务中断', READY: '已就绪', CORRUPT: '文件损坏', MISSING: '文件缺失', PRESENT: '已下载', UNAVAILABLE: '存储不可访问' };
const active = (status?: string) => status === 'QUEUED' || status === 'RUNNING';
const sizeLabel = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

export function DependencyManagerContent() {
  const cache = useQueryClient();
  const [profileId, setProfileId] = useState<string>();
  const [editor, setEditor] = useState<{ profile: DependencyProfile; create: boolean } | null>(null);
  const [selection, setSelection] = useState<string[] | null>(null);
  const [pending, setPending] = useState<{ request: DependencyTaskRequest; names: string[]; versions: Record<string, string> } | null>(null);
  const query = useQuery({
    queryKey: ['platform-flink-dependencies', profileId],
    queryFn: ({ signal }) => getFlinkDependencies(profileId, signal),
    refetchInterval: (q) => active(q.state.data?.latestTask?.status) ? 2000 : 15000,
  });
  const mutation = useMutation({
    mutationFn: startFlinkDependencyTask,
    onSuccess: async () => {
      setPending(null);
      toast.success('任务已创建，可关闭面板，稍后查看结果');
      await cache.invalidateQueries({ queryKey: ['platform-flink-dependencies'] });
    },
    onError: (error) => toast.error(getErrorMessage(error, '创建任务失败')),
  });
  const lastTaskId = query.data?.latestTask?.id;
  const lastTaskStatus = query.data?.latestTask?.status;
  const lastTaskAction = query.data?.latestTask?.action;
  useEffect(() => {
    if (lastTaskAction === 'PUBLISH_RUNTIME' && lastTaskStatus && !active(lastTaskStatus)) {
      void cache.invalidateQueries({ predicate: (q) => q.queryKey.some((key) => typeof key === 'string' && key.includes('/api/flink/jar-resources')) });
    }
  }, [cache, lastTaskId, lastTaskStatus, lastTaskAction]);
  if (query.isPending) return <p className="py-8 text-sm text-muted-foreground">正在读取依赖清单…</p>;
  if (query.isError) return <div role="alert"><p className="text-sm text-rose-600">{getErrorMessage(query.error, '依赖清单加载失败')}</p><Button className="mt-3" onClick={() => void query.refetch()}>重新加载</Button></div>;
  const data = query.data;
  const profile = data.profiles.find((p) => p.id === profileId) ?? data.profiles[0];
  const selected = selection?.filter((id) => data.components.some((row) => row.component.id === id)) ?? data.components.filter((row) => !row.published).map((row) => row.component.id);
  const task = data.latestTask;
  const busy = active(task?.status) || mutation.isPending;
  const disabled = busy || !data.canManage || !profile?.available;
  const failedCount = task?.items.filter((item) => item.status === 'FAILED').length ?? 0;
  const completed = task?.items.filter((item) => item.status === 'SUCCEEDED' || item.status === 'FAILED').length ?? 0;
  const isVersionEditableAction = pending?.request.action === 'PREPARE' || pending?.request.action === 'REDOWNLOAD' || pending?.request.action === 'PUBLISH_RUNTIME';
  const versionsValid = !pending || !isVersionEditableAction || Object.values(pending.versions).every((value) => /^[0-9][A-Za-z0-9._+-]{0,63}$/.test(value) && !value.includes('..'));
  function updatePendingVersion(componentId: string, version: string) {
    setPending((current) => {
      if (!current) return current;
      const versions = { ...current.versions, [componentId]: version };
      return { ...current, versions, request: { ...current.request, componentVersions: versions } };
    });
  }
  function propose(action: DependencyAction, ids = selected) {
    if (!profile) return;
    const filtered = data.components.filter((row) => ids.includes(row.component.id));
    if (action !== 'CLEANUP' && action !== 'RESTART_RUNTIME' && !filtered.length) { toast.info('请先选择可操作的组件'); return; }
    const versions = Object.fromEntries(filtered.map((row) => [row.component.id, row.component.version]));
    setPending({ request: { profileId: profile.id, action, componentIds: filtered.map((row) => row.component.id), artifactIds: action === 'CLEANUP' ? data.cleanupCandidates.map((row) => row.id) : undefined,
      componentVersions: action === 'CLEANUP' || action === 'RESTART_RUNTIME' ? undefined : versions },
      versions,
      names: action === 'CLEANUP' ? data.cleanupCandidates.map((row) => `${row.componentId} ${row.version} · ${sizeLabel(row.byteSize)}`) : filtered.map((row) => `${row.component.name} ${row.component.version}`) });
  }
  return <div className="space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-64"><SelectField label="Flink 版本" value={profile?.id ?? ''} options={data.profiles.map((p) => ({ value: p.id, label: p.available ? p.label : `${p.label} · 未启用` }))} onValueChange={(value) => { setProfileId(value); setSelection(null); }} /></div>
      <div className="flex flex-wrap gap-2">
        {data.canManage ? <>
          <Button size="sm" disabled={busy} onClick={() => setEditor({ create: true, profile: { id: '', flinkVersion: '', minimumFlinkVersion: '', label: '', available: true, reason: '', components: [] } })}>新增版本线</Button>
          <Button size="sm" disabled={busy || !profile} onClick={() => { if (profile) setEditor({ create: false, profile: { ...profile, components: data.components.map((row) => row.component) } }); }}>维护版本与组件</Button>
        </> : null}
      <Button size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}><RefreshCw className="h-4 w-4" />刷新</Button></div>
    </div>
    {profile ? <p className="text-xs text-muted-foreground">最低支持 Flink {profile.minimumFlinkVersion}</p> : null}
    {!profile?.available ? <p className="rounded-lg bg-amber-50 p-4 text-sm text-amber-800">{profile?.reason}</p> : <>
      <p className="text-sm text-muted-foreground">依赖统一保存在平台制品存储。已有有效文件不会重复下载。</p>
      {!data.canManage ? <p className="text-sm text-amber-700">仅平台管理员可执行依赖管理操作。</p> : null}
      <div className="rounded-lg border border-border bg-slate-50 p-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-3"><span>内置运行时依赖：{data.runtimeStatus === 'PUBLISHED' ? '已发布' : data.runtimeStatus === 'UNAVAILABLE' ? '存储不可访问' : '未发布'}</span>
          {data.canPublishRuntime ? <Button size="sm" disabled={disabled || !selected.length} onClick={() => propose('PUBLISH_RUNTIME')}>准备并发布</Button> : null}</div>
        <p className="mt-2 text-xs text-muted-foreground">仅处理勾选组件；已发布的相同版本直接复用，未勾选的已发布组件继续保留。首次必须勾选当前版本线全部组件建立完整清单，已有有效文件会复用；后续可按需发布。等待首次启动的内置 Flink 会自动安装；已运行实例在下次启动时使用新清单，不会自动重启。</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={disabled} onClick={() => setSelection(data.components.filter((row) => !row.published).map((row) => row.component.id))}>选择待发布项</Button>
        <span className="text-xs text-muted-foreground">已选 {selected.length} / {data.components.length}</span>
        <Button size="sm" disabled={disabled || !selected.length} onClick={() => propose('CHECK')}>检查依赖</Button>
        <Button size="sm" disabled={disabled || !data.cleanupCandidates.length} onClick={() => propose('CLEANUP')}>清理旧下载包（{data.cleanupCandidates.length}）</Button>
      </div>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full min-w-[900px] text-left text-sm">
          <thead className="bg-slate-50"><tr>
            <th className="p-3"><input type="checkbox" aria-label="选择全部依赖" checked={selected.length === data.components.length && selected.length > 0} onChange={(e) => setSelection(e.target.checked ? data.components.map((r) => r.component.id) : [])} /></th>
            <th className="p-3">组件</th><th className="p-3">版本</th><th className="p-3">依赖状态</th><th className="p-3">S3 路径</th><th className="p-3">运行时清单</th><th className="p-3">操作</th>
          </tr></thead>
          <tbody className="divide-y divide-border-subtle">{data.components.map((row) => <tr key={row.component.id}>
            <td className="p-3"><input type="checkbox" aria-label={`选择 ${row.component.name}`} checked={selected.includes(row.component.id)} onChange={(e) => setSelection(e.target.checked ? [...selected, row.component.id] : selected.filter((id) => id !== row.component.id))} /></td>
            <th scope="row" className="p-3 font-medium"><div>{row.component.name}</div><div className="mt-1 break-all font-mono text-xs font-normal text-muted-foreground">{row.component.id}-{row.component.version}.jar</div></th>
            <td className="p-3 font-mono text-xs">{row.component.version}</td>
            <td className="p-3"><Badge tone={row.published || row.stored?.status === 'READY' || (!row.stored && row.existing?.status === 'PRESENT') ? 'success' : row.stored?.status === 'CORRUPT' ? 'danger' : 'neutral'}>{row.published ? '已发布' : statusLabel[row.stored?.status ?? row.existing?.status ?? ''] ?? '未下载'}</Badge>{row.stored || row.existing?.status === 'PRESENT' ? <span className="ml-2 text-xs text-muted-foreground">{sizeLabel(row.stored?.byteSize ?? row.existing?.byteSize ?? 0)}</span> : null}</td>
            <td className="max-w-sm break-all p-3 font-mono text-xs text-muted-foreground">{(row.published ? row.publishedUri : row.stored?.storageUri ?? row.existing?.storageUri) ?? '尚未存储'}</td>
            <td className="p-3 text-muted-foreground">{row.published ? '当前版本已发布' : data.runtimeStatus === 'UNAVAILABLE' ? '状态不可用' : row.publishedVersion ? `已发布 ${row.publishedVersion}；当前文件待发布` : '当前版本待发布'}</td>
            <td className="p-3"><Button size="sm" variant="ghost" disabled={disabled} onClick={() => propose(row.stored || row.existing ? 'REDOWNLOAD' : 'PREPARE', [row.component.id])}>{row.stored || row.existing ? '重新下载' : '准备'}</Button></td>
          </tr>)}</tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">已下载表示存储中已有文件；已就绪表示文件已完成准备；已发布表示该文件已写入运行时发布清单。检查依赖会核对文件完整性。已发布不代表运行中的作业已使用新文件，也不会更改旧作业的附加 JAR 选择。清理仅删除本管理器准备区中未引用的旧下载包，不会清理 1.3.6 已登记的 Flink JAR 资源或其 S3 对象。</p>
    </>}
    {task ? <section className="rounded-lg border border-border p-4" aria-label="依赖任务进度">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">{actionLabel[task.action]} · {task.profileId}</h3><span className="text-sm">{statusLabel[task.status] ?? task.status} · 已处理 {completed}/{task.items.length}{failedCount ? ` · ${failedCount} 项失败` : ''}</span></div>
      <progress aria-label="任务完成进度" className="mt-3 h-2 w-full" value={completed} max={Math.max(1, task.items.length)} />
      {task.status === 'INTERRUPTED' ? <p className="mt-2 text-sm text-amber-700">任务因服务中断而停止，请重新发起。已准备文件会保留。</p> : null}
      <ul className="mt-3 space-y-2 text-xs">{task.items.map((item) => <li key={item.id} className="flex flex-wrap justify-between gap-2"><span>{item.name}</span><span className={item.status === 'FAILED' ? 'text-rose-600' : 'text-muted-foreground'}>{statusLabel[item.status] ?? item.status}{item.status === 'RUNNING' && item.bytes > 0 ? ` · ${sizeLabel(item.bytes)}` : ''}{item.message ? ` · ${item.message}` : ''}</span></li>)}</ul>
      {!busy && task.status === 'FAILED' && task.profileId === profile?.id && task.action !== 'CLEANUP' ? <Button className="mt-3" size="sm" disabled={!data.canManage} onClick={() => propose(task.action, task.items.filter((i) => i.status === 'FAILED').map((i) => i.id))}>重试失败项</Button> : null}
    </section> : null}
    {editor ? <FlinkDependencyProfileEditor initial={editor.profile} create={editor.create} onClose={() => setEditor(null)} onSaved={async (saved) => {
      setProfileId(saved.id); setSelection(null);
      await cache.invalidateQueries({ queryKey: ['platform-flink-dependencies'] });
    }} /> : null}
    <ConfirmModal open={Boolean(pending)} onClose={() => setPending(null)} title={pending ? actionLabel[pending.request.action] : ''} confirmLabel="开始执行" confirmDisabled={!versionsValid} loading={mutation.isPending} tone={pending?.request.action === 'CLEANUP' ? 'danger' : 'default'} size="xl" className="max-h-[90vh]" onConfirm={() => { if (pending) mutation.mutate(pending.request); }} description={<div className="space-y-3"><p>{pending?.request.action === 'CLEANUP' ? '将删除以下未引用的旧下载包，执行前会再次检查引用。不会清理 1.3.6 已登记的 Flink JAR 资源。' : pending?.request.action === 'PUBLISH_RUNTIME' ? '首次发布须勾选当前版本线全部组件；后续仅处理以下勾选组件，可调整其 Maven 版本。已发布的相同版本直接复用；未勾选的已发布组件继续保留，未勾选的新组件不会发布。所选组件全部成功后更新清单；失败时保留原清单，不会改写已有作业引用或重启运行中实例。' : pending?.request.action === 'CHECK' ? '检查以下组件的文件完整性。' : '可调整依赖版本；已有有效文件会按所选版本复用，重新下载会重新获取所选包。'}</p>{isVersionEditableAction ? <ul className="max-h-[60vh] space-y-2 overflow-y-auto">{data.components.filter((row) => pending.request.componentIds?.includes(row.component.id)).map((row) => <li key={row.component.id} className="flex items-center justify-between gap-3 rounded border border-border p-2 text-xs"><span className="min-w-0 flex-1">{row.component.name}<span className="ml-2 text-muted-foreground">{row.component.id}</span></span><label className="flex shrink-0 items-center gap-2">版本<input aria-label={`${row.component.name} 版本`} className="h-8 w-36 rounded border border-border px-2 font-mono" value={pending.versions[row.component.id] ?? ''} maxLength={64} onChange={(event) => updatePendingVersion(row.component.id, event.target.value)} /></label></li>)}</ul> : pending ? <ul className="max-h-64 space-y-1 overflow-y-auto text-xs">{pending.names.map((name) => <li key={name}>{name}</li>)}</ul> : null}</div>} />
  </div>;
}
