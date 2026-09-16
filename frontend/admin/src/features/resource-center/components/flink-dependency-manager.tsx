'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, RefreshCw } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { Badge, Button, ConfirmModal, Modal, SelectField } from '@/components/ui';
import { getFlinkDependencies, startFlinkDependencyTask, type DependencyAction, type DependencyTaskRequest } from '@/shared/api';
import { useTenantStore } from '@/stores/tenant-store';
import { getErrorMessage } from '@/lib/error-message';

const actionLabel: Record<DependencyAction, string> = { PREPARE: '准备依赖', CHECK: '检查依赖', REDOWNLOAD: '重新下载', REGISTER: '登记至 JAR 资源', CLEANUP: '清理旧包', PUBLISH_RUNTIME: '发布运行时依赖' };
const statusLabel: Record<string, string> = { QUEUED: '等待中', RUNNING: '处理中', SUCCEEDED: '完成', FAILED: '失败', INTERRUPTED: '任务中断', READY: '已就绪', CORRUPT: '文件损坏', MISSING: '文件缺失', PRESENT: '已下载', UNAVAILABLE: '存储不可访问' };
const active = (status?: string) => status === 'QUEUED' || status === 'RUNNING';
const sizeLabel = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

export function FlinkDependencyManager() {
  const [open, setOpen] = useState(false);
  const tenant = useTenantStore((state) => state.selectedTenantSlug);
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  function changeOpen(value: boolean) {
    setOpen(value);
    if (!value && params.get('dependencies') === '1') {
      const next = new URLSearchParams(params.toString());
      next.delete('dependencies');
      router.replace(`${pathname}?${next}`, { scroll: false });
    }
  }
  return <>
    <Button size="sm" onClick={() => setOpen(true)}><Download className="h-3.5 w-3.5" />依赖管理</Button>
    <Modal title="依赖管理" description="统一在 S3 中准备和检查依赖，无需维护本地 JAR。" open={open || params.get('dependencies') === '1'} onOpenChange={changeOpen} size="wide" placement="right" showFooter={false}>
      <DependencyManagerContent key={tenant ?? 'default'} />
    </Modal>
  </>;
}

export function DependencyManagerContent() {
  const tenant = useTenantStore((state) => state.selectedTenantSlug);
  const cache = useQueryClient();
  const [profileId, setProfileId] = useState<string>();
  const [selection, setSelection] = useState<string[] | null>(null);
  const [pending, setPending] = useState<{ request: DependencyTaskRequest; names: string[] } | null>(null);
  const query = useQuery({
    queryKey: ['flink-dependencies', tenant, profileId],
    queryFn: ({ signal }) => getFlinkDependencies(profileId, signal),
    refetchInterval: (q) => active(q.state.data?.latestTask?.status) ? 2000 : 15000,
  });
  const mutation = useMutation({
    mutationFn: startFlinkDependencyTask,
    onSuccess: async () => {
      setPending(null);
      toast.success('任务已创建，可关闭面板，稍后查看结果');
      await cache.invalidateQueries({ queryKey: ['flink-dependencies', tenant] });
    },
    onError: (error) => toast.error(getErrorMessage(error, '创建任务失败')),
  });
  const lastTaskId = query.data?.latestTask?.id;
  const lastTaskStatus = query.data?.latestTask?.status;
  const lastTaskAction = query.data?.latestTask?.action;
  useEffect(() => {
    if ((lastTaskAction === 'REGISTER' || lastTaskAction === 'PUBLISH_RUNTIME') && lastTaskStatus && !active(lastTaskStatus)) {
      void cache.invalidateQueries({ predicate: (q) => q.queryKey.some((key) => typeof key === 'string' && key.includes('/api/flink/jar-resources')) });
    }
  }, [cache, lastTaskId, lastTaskStatus, lastTaskAction]);
  if (query.isPending) return <p className="py-8 text-sm text-muted-foreground">正在读取依赖清单…</p>;
  if (query.isError) return <div role="alert"><p className="text-sm text-rose-600">{getErrorMessage(query.error, '依赖清单加载失败')}</p><Button className="mt-3" onClick={() => void query.refetch()}>重新加载</Button></div>;
  const data = query.data;
  const profile = data.profiles.find((p) => p.id === profileId) ?? data.profiles[0];
  const selected = selection ?? data.components.map((row) => row.component.id);
  const task = data.latestTask;
  const busy = active(task?.status) || mutation.isPending;
  const disabled = busy || !data.canManage || !profile?.available;
  const failedCount = task?.items.filter((item) => item.status === 'FAILED').length ?? 0;
  const completed = task?.items.filter((item) => item.status === 'SUCCEEDED' || item.status === 'FAILED').length ?? 0;
  function propose(action: DependencyAction, ids = selected) {
    if (!profile) return;
    const rows = action === 'PUBLISH_RUNTIME' ? data.components : data.components.filter((row) => ids.includes(row.component.id));
    const filtered = action === 'REGISTER' ? rows.filter((row) => row.stored?.status === 'READY' && !row.registered) : rows;
    if (action !== 'CLEANUP' && !filtered.length) { toast.info('请先选择可操作的组件'); return; }
    setPending({ request: { profileId: profile.id, action, componentIds: filtered.map((row) => row.component.id), artifactIds: action === 'CLEANUP' ? data.cleanupCandidates.map((row) => row.id) : undefined },
      names: action === 'CLEANUP' ? data.cleanupCandidates.map((row) => `${row.componentId} ${row.version} · ${sizeLabel(row.byteSize)}`) : filtered.map((row) => `${row.component.name} ${row.component.version}`) });
  }
  return <div className="space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-64"><SelectField label="Flink 版本" value={profile?.id ?? ''} options={data.profiles.map((p) => ({ value: p.id, label: p.available ? p.label : `${p.label} · 配套不完整` }))} onValueChange={(value) => { setProfileId(value); setSelection(null); }} /></div>
      <Button size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}><RefreshCw className="h-4 w-4" />刷新</Button>
    </div>
    {!profile?.available ? <p className="rounded-lg bg-amber-50 p-4 text-sm text-amber-800">{profile?.reason}</p> : <>
      <p className="text-sm text-muted-foreground">自动识别平台内置及当前工作空间的同版本依赖，已有文件无需重复下载。新下载按工作空间、Flink 版本独立保存。</p>
      {!data.canManage ? <p className="text-sm text-amber-700">仅工作空间管理员可执行依赖管理操作。</p> : null}
      <div className="rounded-lg border border-border bg-slate-50 p-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-3"><span>内置运行时依赖：{data.runtimeStatus === 'PUBLISHED' ? '已发布' : data.runtimeStatus === 'UNAVAILABLE' ? '存储不可访问' : '未发布'}</span>
          {data.canPublishRuntime ? <Button size="sm" disabled={disabled || !data.components.every((r) => r.stored?.status === 'READY' || r.existing?.status === 'PRESENT')} onClick={() => propose('PUBLISH_RUNTIME')}>发布运行时依赖</Button> : null}</div>
        <p className="mt-2 text-xs text-muted-foreground">准备全部组件后，由平台管理员发布。等待首次启动的内置 Flink 会自动安装；已运行实例在下次启动时使用新清单，不会自动重启。</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="primary" disabled={disabled || !selected.length} onClick={() => propose('PREPARE')}>准备依赖</Button>
        <Button size="sm" disabled={disabled || !selected.length} onClick={() => propose('CHECK')}>检查依赖</Button>
        <Button size="sm" disabled={disabled || !data.components.some((r) => selected.includes(r.component.id) && r.stored?.status === 'READY' && !r.registered)} onClick={() => propose('REGISTER')}>登记已就绪依赖</Button>
        <Button size="sm" disabled={disabled || !data.cleanupCandidates.length} onClick={() => propose('CLEANUP')}>清理旧包（{data.cleanupCandidates.length}）</Button>
      </div>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full min-w-[680px] text-left text-sm">
          <thead className="bg-slate-50"><tr>
            <th className="p-3"><input type="checkbox" aria-label="选择全部依赖" checked={selected.length === data.components.length && selected.length > 0} onChange={(e) => setSelection(e.target.checked ? data.components.map((r) => r.component.id) : [])} /></th>
            <th className="p-3">组件</th><th className="p-3">版本</th><th className="p-3">依赖状态</th><th className="p-3">JAR 资源</th><th className="p-3">操作</th>
          </tr></thead>
          <tbody className="divide-y divide-border-subtle">{data.components.map((row) => <tr key={row.component.id}>
            <td className="p-3"><input type="checkbox" aria-label={`选择 ${row.component.name}`} checked={selected.includes(row.component.id)} onChange={(e) => setSelection(e.target.checked ? [...selected, row.component.id] : selected.filter((id) => id !== row.component.id))} /></td>
            <th scope="row" className="p-3 font-medium"><div>{row.component.name}</div><div className="mt-1 break-all font-mono text-xs font-normal text-muted-foreground">{row.component.id}-{row.component.version}.jar</div></th>
            <td className="p-3 font-mono text-xs">{row.component.version}</td>
            <td className="p-3"><Badge tone={row.stored?.status === 'READY' || (!row.stored && row.existing?.status === 'PRESENT') ? 'success' : row.stored?.status === 'CORRUPT' ? 'danger' : 'neutral'}>{statusLabel[row.stored?.status ?? row.existing?.status ?? ''] ?? '未下载'}</Badge>{row.stored || row.existing?.status === 'PRESENT' ? <span className="ml-2 text-xs text-muted-foreground">{sizeLabel(row.stored?.byteSize ?? row.existing?.byteSize ?? 0)}</span> : null}</td>
            <td className="p-3 text-muted-foreground">{row.existing?.scope === 'PLATFORM' ? '平台内置' : row.registered ? '已登记' : '未登记'}</td>
            <td className="p-3"><Button size="sm" variant="ghost" disabled={disabled} onClick={() => propose(row.stored || row.existing ? 'REDOWNLOAD' : 'PREPARE', [row.component.id])}>{row.stored || row.existing ? '重新下载' : '下载'}</Button></td>
          </tr>)}</tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">已下载表示存储中的文件存在；检查会核对保存的校验值与 JAR 完整性。此处不代表运行时已加载。清理仅针对未引用的托管旧包。</p>
    </>}
    {task ? <section className="rounded-lg border border-border p-4" aria-label="依赖任务进度">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">{actionLabel[task.action]} · {task.profileId}</h3><span className="text-sm">{statusLabel[task.status] ?? task.status} · 已处理 {completed}/{task.items.length}{failedCount ? ` · ${failedCount} 项失败` : ''}</span></div>
      <progress aria-label="任务完成进度" className="mt-3 h-2 w-full" value={completed} max={Math.max(1, task.items.length)} />
      {task.status === 'INTERRUPTED' ? <p className="mt-2 text-sm text-amber-700">任务因服务中断而停止，请重新发起。已准备文件会保留。</p> : null}
      <ul className="mt-3 space-y-2 text-xs">{task.items.map((item) => <li key={item.id} className="flex flex-wrap justify-between gap-2"><span>{item.name}</span><span className={item.status === 'FAILED' ? 'text-rose-600' : 'text-muted-foreground'}>{statusLabel[item.status] ?? item.status}{item.status === 'RUNNING' && item.bytes > 0 ? ` · ${sizeLabel(item.bytes)}` : ''}{item.message ? ` · ${item.message}` : ''}</span></li>)}</ul>
      {!busy && task.status === 'FAILED' && task.profileId === profile?.id && task.action !== 'CLEANUP' ? <Button className="mt-3" size="sm" disabled={!data.canManage} onClick={() => propose(task.action, task.items.filter((i) => i.status === 'FAILED').map((i) => i.id))}>重试失败项</Button> : null}
      {task.status === 'SUCCEEDED' && task.action === 'REGISTER' ? <Button className="mt-3" size="sm" onClick={() => void cache.invalidateQueries({ predicate: (q) => q.queryKey.some((key) => typeof key === 'string' && key.includes('/api/flink/jar-resources')) })}>刷新 JAR 资源列表</Button> : null}
    </section> : null}
    <ConfirmModal open={Boolean(pending)} onClose={() => setPending(null)} title={pending ? actionLabel[pending.request.action] : ''} confirmLabel="开始执行" loading={mutation.isPending} tone={pending?.request.action === 'CLEANUP' ? 'danger' : 'default'} onConfirm={() => { if (pending) mutation.mutate(pending.request); }} description={<div className="space-y-3"><p>{pending?.request.action === 'CLEANUP' ? '将删除以下未引用旧包，执行前会再次检查引用。' : pending?.request.action === 'REGISTER' ? '登记为可选 JAR 资源，不会自动应用到运行时。' : pending?.request.action === 'PUBLISH_RUNTIME' ? '发布完整版本清单并更新平台默认 JAR 资源，供所有工作空间使用。等待启动的内置 Flink 将从 S3 自动安装；不会重启运行中的实例。' : pending?.request.action === 'CHECK' ? '检查以下组件的文件完整性。' : '将准备以下组件，已有有效文件自动跳过；重新下载会重新获取所选包。'}</p><ul className="max-h-64 space-y-1 overflow-y-auto text-xs">{pending?.names.map((name) => <li key={name}>{name}</li>)}</ul></div>} />
  </div>;
}
