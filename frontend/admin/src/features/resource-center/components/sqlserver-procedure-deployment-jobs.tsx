'use client';

import { useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/shared/api/client';
import type { DataSourceConnectionResponse } from '@/shared/api';
import { Badge, Button, ConfirmModal, Field, Modal, SelectField, Textarea, Tooltip } from '@/components/ui';
import { ColumnFilterHeader } from '@/components/data-display/table-column-controls';
import { TablePagination } from '@/components/data-display/table-shell';
import { FloatingMenu } from '@/components/ui/floating-menu';
import { MoreHorizontal, Pencil, Rocket, Search, Trash2, Unplug } from 'lucide-react';
import { ResourceActionButton } from '@/features/resource-center/components/resource-action-button';
import { getErrorMessage } from '@/lib/error-message';
import { toast } from '@/lib/toast';

type Deployment = { dataSourceId: number; dataSourceName: string; deploymentStatus: string; lastError?: string; deployedAt?: string };
type DeploymentJob = {
  id: number; jobName: string; groupName?: string; sqlContent: string; procedureSchema: string;
  procedureName: string; status: string; description?: string; deployments: Deployment[];
};
type JobForm = { jobName: string; groupName: string; sqlContent: string; status: string; description: string };
const emptyForm: JobForm = { jobName: '', groupName: '', sqlContent: 'CREATE OR ALTER PROCEDURE dbo.usp_example\nAS\nBEGIN\n    SET NOCOUNT ON;\nEND;', status: 'ACTIVE', description: '' };
const base = '/api/sqlserver/procedure-deployment-jobs';

export function SqlServerProcedureDeploymentJobs({ sources, canCreate, canUpdate, canDelete }: {
  sources: DataSourceConnectionResponse[]; canCreate: boolean; canUpdate: boolean; canDelete: boolean;
}) {
  const queryClient = useQueryClient();
  const jobs = useQuery({ queryKey: ['sqlserver-procedure-deployment-jobs'], queryFn: () => apiClient<DeploymentJob[]>(base) });
  const [editing, setEditing] = useState<DeploymentJob | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<JobForm>(emptyForm);
  const [deploying, setDeploying] = useState<DeploymentJob | null>(null);
  const [uninstalling, setUninstalling] = useState<DeploymentJob | null>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);
  const [deployingBusy, setDeployingBusy] = useState(false);
  const [uninstallingBusy, setUninstallingBusy] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [groupFilter, setGroupFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [actionMenuKey, setActionMenuKey] = useState<string | null>(null);
  const actionMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const [pendingDelete, setPendingDelete] = useState<DeploymentJob | null>(null);
  const sqlServerSources = sources.filter((source) => source.engine === 'SQLSERVER' && source.status !== 'INACTIVE' && source.id != null);
  const groups = useMemo(() => [...new Set((jobs.data ?? []).map((job) => job.groupName?.trim() || '未分组'))].sort((a, b) => a.localeCompare(b, 'zh-CN')), [jobs.data]);
  const filteredJobs = useMemo(() => (jobs.data ?? []).filter((job) => {
    const search = keyword.trim().toLocaleLowerCase();
    const group = job.groupName?.trim() || '未分组';
    const matchesSearch = !search || [job.jobName, job.groupName, job.procedureSchema, job.procedureName, job.description, job.sqlContent]
      .some((value) => value?.toLocaleLowerCase().includes(search));
    return matchesSearch && (groupFilter === 'all' || group === groupFilter) && (statusFilter === 'all' || job.status === statusFilter);
  }), [jobs.data, keyword, groupFilter, statusFilter]);
  const pageCount = Math.max(1, Math.ceil(filteredJobs.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const visibleJobs = filteredJobs.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  async function save() {
    setSaving(true);
    try {
      await apiClient(editing ? `${base}/${editing.id}` : base, {
        method: editing ? 'PUT' : 'POST', body: JSON.stringify(form),
      });
      toast.success('过程部署作业已保存');
      setEditing(null); setForm(emptyForm); setFormOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['sqlserver-procedure-deployment-jobs'] });
    } catch (error) { toast.error(getErrorMessage(error, '保存部署作业失败')); }
    finally { setSaving(false); }
  }

  async function remove() {
    if (!pendingDelete) return;
    try {
      await apiClient(`${base}/${pendingDelete.id}`, { method: 'DELETE' });
      toast.success('部署作业已删除');
      setPendingDelete(null);
      await queryClient.invalidateQueries({ queryKey: ['sqlserver-procedure-deployment-jobs'] });
    } catch (error) { toast.error(getErrorMessage(error, '删除部署作业失败')); }
  }

  async function deploy() {
    if (!deploying || !selectedIds.length) return;
    setDeployingBusy(true);
    try {
      const result = await apiClient<Deployment[]>(`${base}/${deploying.id}:deploy`, {
        method: 'POST', body: JSON.stringify({ dataSourceIds: selectedIds }),
      });
      const failed = result.filter((item) => item.deploymentStatus !== 'DEPLOYED').length;
      if (failed) toast.warning(`部署完成，${result.length - failed} 个成功，${failed} 个失败`);
      else toast.success(`已部署到 ${result.length} 个 SQL Server 数据源`);
      await queryClient.invalidateQueries({ queryKey: ['sqlserver-procedure-deployment-jobs'] });
      setDeploying(null); setSelectedIds([]);
    } catch (error) { toast.error(getErrorMessage(error, '部署存储过程失败')); }
    finally { setDeployingBusy(false); }
  }

  async function uninstall() {
    if (!uninstalling || !selectedIds.length) return;
    setUninstallingBusy(true);
    try {
      const result = await apiClient<Deployment[]>(`${base}/${uninstalling.id}:uninstall`, {
        method: 'POST', body: JSON.stringify({ dataSourceIds: selectedIds }),
      });
      const failed = result.filter((item) => item.deploymentStatus !== 'UNINSTALLED').length;
      if (failed) toast.warning(`卸载完成，${result.length - failed} 个成功，${failed} 个失败`);
      else toast.success(`已从 ${result.length} 个 SQL Server 数据源卸载存储过程`);
      await queryClient.invalidateQueries({ queryKey: ['sqlserver-procedure-deployment-jobs'] });
      setUninstalling(null); setSelectedIds([]);
    } catch (error) { toast.error(getErrorMessage(error, '卸载存储过程失败')); }
    finally { setUninstallingBusy(false); }
  }

  function edit(job: DeploymentJob) {
    setEditing(job);
    setFormOpen(true);
    setForm({ jobName: job.jobName ?? '', groupName: job.groupName ?? '', sqlContent: job.sqlContent ?? '', status: job.status ?? 'ACTIVE', description: job.description ?? '' });
  }

  const canSubmit = Boolean(form.jobName.trim() && form.sqlContent.trim());

  return <div className="min-w-0 bg-white">
    <div className="flex flex-col gap-3 border-b border-border-subtle p-4 md:flex-row md:items-center md:justify-between">
      <label className="relative max-w-sm flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input aria-label="搜索过程部署作业" value={keyword} onChange={(event) => { setKeyword(event.target.value); setPage(1); }}
          placeholder="搜索作业、分组、过程名或 SQL" className="h-9 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-sm placeholder-slate-400 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15" />
      </label>
      {canCreate ? <Button size="sm" variant="primary" onClick={() => { setEditing(null); setForm(emptyForm); setFormOpen(true); }}>添加部署作业</Button> : null}
    </div>
    {jobs.isError ? <div className="flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
      <span>加载部署作业失败。{getErrorMessage(jobs.error, '')}</span>
      <Button size="sm" variant="secondary" onClick={() => void jobs.refetch()}>重试</Button>
    </div> : null}
    {jobs.isPending ? <p className="text-sm text-muted-foreground">正在加载…</p> : null}
    <div className="overflow-x-auto">
      <div className="min-w-[980px]">
        <div className="grid grid-cols-[minmax(220px,1.5fr)_minmax(110px,.7fr)_minmax(150px,1fr)_90px_minmax(210px,1.3fr)_110px] items-center gap-4 border-b border-border-subtle bg-slate-50/70 px-5 py-2 text-xs font-semibold text-slate-500">
          <span>作业</span>
          <ColumnFilterHeader activeValue={groupFilter} label="分组" onChange={(value) => { setGroupFilter(value); setPage(1); }} options={[{ key: 'all', label: '全部' }, ...groups.map((group) => ({ key: group, label: group }))]} />
          <span>存储过程</span>
          <ColumnFilterHeader activeValue={statusFilter} label="状态" onChange={(value) => { setStatusFilter(value); setPage(1); }} options={[{ key: 'all', label: '全部' }, { key: 'ACTIVE', label: '启用' }, { key: 'INACTIVE', label: '停用' }]} />
          <span>部署状态</span>
          <span className="text-right">操作</span>
        </div>
        {jobs.isPending ? <div className="px-5 py-12 text-center text-sm font-medium text-slate-400">正在加载 SQL Server 过程部署…</div> : null}
        {!jobs.isPending && !jobs.isError && visibleJobs.map((job) => {
          const deployments = job.deployments ?? [];
          const deployed = deployments.filter((item) => item.deploymentStatus === 'DEPLOYED').length;
          const outdated = deployments.filter((item) => item.deploymentStatus === 'OUTDATED').length;
          const failed = deployments.filter((item) => item.deploymentStatus === 'FAILED').length;
          const activeDeployments = deployments.filter((item) => item.deploymentStatus !== 'UNINSTALLED');
          const canDeploy = job.status === 'ACTIVE' && sqlServerSources.length > 0;
          const menuKey = String(job.id);
          return <div key={job.id} className="grid cursor-pointer grid-cols-[minmax(220px,1.5fr)_minmax(110px,.7fr)_minmax(150px,1fr)_90px_minmax(210px,1.3fr)_110px] items-center gap-4 border-b border-border-subtle px-5 py-3 text-sm transition hover:bg-slate-50 last:border-b-0" onClick={() => canUpdate && edit(job)}>
            <div className="min-w-0">
              <Tooltip asChild content={job.jobName}><div className="truncate font-bold text-slate-900">{job.jobName}</div></Tooltip>
              <Tooltip asChild content={job.description || job.sqlContent}><div className="mt-1 truncate text-xs font-medium text-slate-400">{job.description || job.sqlContent.split(/\\r?\\n/)[0]}</div></Tooltip>
            </div>
            <Tooltip asChild content={job.groupName || '未分组'}><span className="truncate text-slate-600">{job.groupName || '未分组'}</span></Tooltip>
            <Tooltip asChild content={`${job.procedureSchema}.${job.procedureName}`}><span className="truncate font-mono text-xs text-slate-600">{job.procedureSchema}.{job.procedureName}</span></Tooltip>
            <Badge tone={job.status === 'ACTIVE' ? 'success' : 'neutral'}>{job.status === 'ACTIVE' ? '启用' : '停用'}</Badge>
            <div className="flex flex-wrap gap-1.5">
              {deployed ? <Badge tone="success">{deployed} 已部署</Badge> : null}
              {outdated ? <Badge tone="warning">{outdated} 待更新</Badge> : null}
              {failed ? <Tooltip content={deployments.filter((item) => item.deploymentStatus === 'FAILED').map((item) => `${item.dataSourceName}：${item.lastError || '操作失败'}`).join('；')}><span><Badge tone="danger">{failed} 失败</Badge></span></Tooltip> : null}
              {deployments.some((item) => item.deploymentStatus === 'UNINSTALLED') ? <Badge tone="neutral">{deployments.filter((item) => item.deploymentStatus === 'UNINSTALLED').length} 已卸载</Badge> : null}
              {!activeDeployments.length && !deployments.some((item) => item.deploymentStatus === 'UNINSTALLED') ? <span className="text-xs text-slate-400">尚未部署</span> : null}
            </div>
            <div className="flex justify-end gap-2" onClick={(event) => event.stopPropagation()}>
              <ResourceActionButton disabled={!canDeploy} label={!job.status || job.status !== 'ACTIVE' ? '作业已停用' : sqlServerSources.length ? '部署定义' : '没有启用的 SQL Server 数据源'} onClick={() => { setDeploying(job); setSelectedIds(sqlServerSources.filter((source) => !deployments.some((item) => item.dataSourceId === source.id && item.deploymentStatus === 'DEPLOYED')).map((source) => source.id!)); }}><Rocket className="h-3.5 w-3.5" /></ResourceActionButton>
              <ResourceActionButton disabled={!activeDeployments.length} label={activeDeployments.length ? '卸载目标数据库中的存储过程' : '没有待卸载的部署'} onClick={() => { setUninstalling(job); setSelectedIds(activeDeployments.map((item) => item.dataSourceId)); }}><Unplug className="h-3.5 w-3.5" /></ResourceActionButton>
              {canUpdate ? <ResourceActionButton label="编辑" onClick={() => edit(job)}><Pencil className="h-3.5 w-3.5" /></ResourceActionButton> : null}
              <ResourceActionButton label="更多操作" aria-haspopup="menu" aria-expanded={actionMenuKey === menuKey} onClick={(event) => { actionMenuTriggerRef.current = event.currentTarget; setActionMenuKey(actionMenuKey === menuKey ? null : menuKey); }}><MoreHorizontal className="h-3.5 w-3.5" /></ResourceActionButton>
              <FloatingMenu align="end" role="menu" aria-label={`${job.jobName} 部署作业操作`} width={176} className="overflow-hidden py-1" triggerRef={actionMenuTriggerRef} open={actionMenuKey === menuKey} onClose={() => setActionMenuKey(null)}>
                {canDelete ? <button type="button" role="menuitem" className="flex h-8 w-full items-center gap-2 px-3 text-xs font-semibold text-rose-600 transition hover:bg-rose-50" onClick={() => { setActionMenuKey(null); setPendingDelete(job); }}><Trash2 className="h-3.5 w-3.5" />删除部署作业</button> : null}
              </FloatingMenu>
            </div>
          </div>;
        })}
        {!jobs.isPending && !jobs.isError && !visibleJobs.length ? <div className="px-5 py-12 text-center text-sm font-medium text-slate-400">{jobs.data?.length ? '没有匹配的过程部署作业' : '暂无 SQL Server 过程部署'}</div> : null}
      </div>
    </div>
    <TablePagination disabled={jobs.isFetching || saving} end={Math.min(currentPage * pageSize, filteredJobs.length)} onPageChange={setPage}
      onPageSizeChange={(size) => { setPage(1); setPageSize(size); }} page={currentPage} pageCount={pageCount} pageSize={pageSize}
      start={filteredJobs.length ? (currentPage - 1) * pageSize + 1 : 0} total={filteredJobs.length} />
    {formOpen ? <Modal disabled={saving} size="xl" submitDisabled={!canSubmit} submitLoading={saving}
      onOpenChange={(open) => { if (!open) { setFormOpen(false); setEditing(null); setForm(emptyForm); } }}
      onSubmit={save} open submitLabel={editing ? '保存' : '添加'}
      title={editing ? `编辑 ${editing.jobName}` : '添加 SQL Server 过程部署'}>
      <div className="grid gap-4 md:grid-cols-2">
          <Field label="作业名称" required value={form.jobName} onChange={(e) => setForm({ ...form, jobName: e.target.value })}
            error={formOpen && !form.jobName.trim() ? '请输入作业名称' : undefined} />
          <Field label="分组" value={form.groupName} onChange={(e) => setForm({ ...form, groupName: e.target.value })} placeholder="例如：WMS" />
          <SelectField label="部署作业状态" disabled={saving} value={form.status} onValueChange={(status) => setForm({ ...form, status })}
            options={[{ label: '启用', value: 'ACTIVE' }, { label: '停用', value: 'INACTIVE' }]} />
          <Field label="描述" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="例如：WMS 月末库存汇总" />
        <div className="md:col-span-2">
        <Textarea label="SQL Server 存储过程定义" required spellCheck={false} className="min-h-[360px] font-mono text-xs leading-5"
          hint="粘贴完整的 CREATE OR ALTER PROCEDURE 定义。保存只记录定义；部署后才会写入选定的 SQL Server 数据库。"
          error={formOpen && !form.sqlContent.trim() ? '请输入存储过程定义' : undefined}
          value={form.sqlContent} onChange={(e) => setForm({ ...form, sqlContent: e.target.value })} />
        </div>
      </div>
    </Modal> : null}
    {deploying ? <Modal open disabled={deployingBusy} onSubmit={deploy} onOpenChange={(open) => { if (!open) setDeploying(null); }} title={`部署「${deploying.jobName}」`} description="将当前保存的过程定义部署到所选数据库。" size="md" submitLabel="部署定义" submitLoading={deployingBusy} submitDisabled={!selectedIds.length} cancelLabel="取消">
      <div className="space-y-3"><p className="text-xs text-muted-foreground">选择一个或多个启用的 SQL Server 数据源；各目标独立部署并记录结果。</p>
        {sqlServerSources.map((source) => {
          const previous = deploying.deployments.find((item) => item.dataSourceId === source.id);
          const upToDate = previous?.deploymentStatus === 'DEPLOYED';
          return <label key={source.id} className="flex cursor-pointer items-start gap-2 rounded-lg border border-border-subtle p-3 text-sm hover:bg-slate-50">
            <input type="checkbox" className="mt-0.5" checked={selectedIds.includes(source.id!)} onChange={(e) => setSelectedIds((ids) => e.target.checked ? [...ids, source.id!] : ids.filter((id) => id !== source.id))} />
            <span className="min-w-0 flex-1"><span className="font-medium">{source.connectionName}</span><span className="ml-2 text-xs text-muted-foreground">{source.databaseName} · {source.address}:{source.port}</span>
              <span className={`mt-1 block text-xs ${upToDate ? 'text-emerald-700' : previous?.deploymentStatus === 'OUTDATED' ? 'text-amber-800' : 'text-muted-foreground'}`}>{upToDate ? '已部署当前定义' : previous?.deploymentStatus === 'OUTDATED' ? '定义已修改，需重新部署' : previous?.deploymentStatus === 'FAILED' ? '上次操作失败，可重试' : previous?.deploymentStatus === 'UNINSTALLED' ? '已卸载，可重新部署' : '尚未部署'}</span>
            </span>
          </label>;
        })}
        {!sqlServerSources.length ? <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">没有启用的 SQL Server 数据源。请先在数据源页面创建并测试连接。</p> : null}
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900">部署会在目标数据库创建或更新存储过程定义，不会执行过程中的业务语句。执行前请确认所选数据源。</p>
        <p className="text-right text-xs text-muted-foreground">已选 {selectedIds.length} 个数据源</p>
      </div>
    </Modal> : null}
    {uninstalling ? <Modal open disabled={uninstallingBusy} onSubmit={uninstall} onOpenChange={(open) => { if (!open) setUninstalling(null); }} title={`卸载「${uninstalling.jobName}」`} description="从所选 SQL Server 数据库删除该存储过程。" size="md" submitLabel="卸载" submitClassName="bg-red-600 text-white hover:bg-red-700" submitLoading={uninstallingBusy} submitDisabled={!selectedIds.length} cancelLabel="取消">
      <div className="space-y-3"><p className="text-xs text-muted-foreground">选择要卸载的目标。卸载不会删除 RayFlow 中的部署作业定义。</p>
        {uninstalling.deployments.filter((item) => item.deploymentStatus !== 'UNINSTALLED').map((deployment) => <label key={deployment.dataSourceId} className="flex cursor-pointer items-start gap-2 rounded-lg border border-border-subtle p-3 text-sm hover:bg-slate-50">
          <input type="checkbox" className="mt-0.5" checked={selectedIds.includes(deployment.dataSourceId)} onChange={(event) => setSelectedIds((ids) => event.target.checked ? [...ids, deployment.dataSourceId] : ids.filter((id) => id !== deployment.dataSourceId))} />
          <span className="min-w-0 flex-1"><span className="font-medium">{deployment.dataSourceName}</span><span className="ml-2 text-xs text-muted-foreground">{deployment.deploymentStatus === 'FAILED' ? '上次操作失败，仍可尝试清理' : deployment.deploymentStatus === 'OUTDATED' ? '定义已过期' : '已部署'}</span></span>
        </label>)}
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs leading-5 text-red-900">将执行 DROP PROCEDURE IF EXISTS {uninstalling.procedureSchema}.{uninstalling.procedureName}。确认所选数据源正确；过程删除后，数据库中依赖它的调用将失败。</p>
        <p className="text-right text-xs text-muted-foreground">已选 {selectedIds.length} 个数据源</p>
      </div>
    </Modal> : null}
    <ConfirmModal open={Boolean(pendingDelete)} title="删除过程部署作业" confirmLabel="删除" tone="danger"
      description={`删除部署作业「${pendingDelete?.jobName ?? ''}」？请先卸载所有目标数据库中的过程；删除这里只移除 RayFlow 定义。`}
      onClose={() => setPendingDelete(null)} onConfirm={remove} />
  </div>;
}
