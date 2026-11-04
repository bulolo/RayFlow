'use client';

import { Tooltip } from '@/components/ui';
import { useMemo, useRef, useState } from 'react';
import { Download, ListTree, MoreHorizontal, Pencil, RefreshCw, Rocket, Search, Trash2, Unplug, WandSparkles } from 'lucide-react';
import CodeMirror from '@uiw/react-codemirror';
import { EditorView } from '@codemirror/view';
import { sql } from '@codemirror/lang-sql';
import { FloatingMenu } from '@/components/ui/floating-menu';
import { DeploymentJobImportButton } from './deployment-job-import-button';
import { exportStarRocksJob, importStarRocksJob } from '../lib/deployment-job-transfer';
import { useMutation, useQuery } from '@tanstack/react-query';
import { type StarRocksConnectionResponse } from '@/shared/api';
import { Badge, Button, ConfirmModal, Field, Modal, SelectField } from '@/components/ui';
import { ColumnFilterHeader } from '@/components/data-display/table-column-controls';
import { TablePagination } from '@/components/data-display/table-shell';
import { ResourceActionButton } from '@/features/resource-center/components/resource-action-button';
import {
  createStarRocksDeploymentJob,
  deleteStarRocksDeploymentJob,
  deployStarRocksDeploymentJob,
  dropStarRocksDeploymentJob,
  emptyDeploymentJobForm,
  listStarRocksDeploymentGroups,
  listStarRocksDeploymentJobs,
  starRocksDeploymentJobsQueryKey,
  syncAllStarRocksDeploymentJobStatus,
  syncStarRocksDeploymentJobStatus,
  updateStarRocksDeploymentJob,
} from '@/features/resource-center/api/starrocks-deployment-jobs';
import {
  activeStarRocksDeployments,
  activeStarRocksDeploymentsForConnection,
  deployableStarRocksConnections,
  hasStarRocksDeploymentsNeedingCleanup,
  starRocksDeploymentsForConnection,
  starRocksDeploymentsNeedingCleanup,
} from '@/features/resource-center/lib/starrocks-deployment-jobs';
import type {
  StarRocksDeploymentJob,
  StarRocksDeploymentJobForm,
  StarRocksDeploymentRecord,
} from '@/features/resource-center/types/starrocks-deployment-jobs';
import { formatDateTime } from '@/shared/domain/resource-format';
import { getErrorMessage } from '@/lib/error-message';
import { toast } from '@/lib/toast';

const deploymentJobsGridColumns = 'grid-cols-[minmax(12rem,1.5fr)_minmax(5rem,.55fr)_minmax(5.5rem,.65fr)_minmax(5.5rem,.7fr)_minmax(5rem,.6fr)_minmax(9rem,1.1fr)_minmax(8rem,1fr)_minmax(8rem,1fr)_minmax(7rem,.8fr)]';

const starRocksSqlEditorTheme = EditorView.theme({
  '&': { fontSize: '14px', color: '#1e293b', backgroundColor: '#ffffff' },
  '.cm-scroller': {
    fontFamily: 'var(--font-mono), ui-monospace, SFMono-Regular, Menlo, monospace',
    lineHeight: '1.7',
  },
  '.cm-content': { padding: '14px 0', caretColor: '#2563eb' },
  '.cm-line': { padding: '0 16px' },
  '.cm-activeLine': { backgroundColor: '#eff6ff' },
  '.cm-gutters': { minWidth: '48px', paddingRight: '8px' },
  '.cm-activeLineGutter': { backgroundColor: '#dbeafe', color: '#1d4ed8' },
}, { dark: false });

export function StarRocksDeploymentJobsPanel({
  connections,
  selectedConnection,
}: {
  connections: StarRocksConnectionResponse[];
  selectedConnection?: StarRocksConnectionResponse | null;
}) {
  const createJob = useMutation({ mutationFn: createStarRocksDeploymentJob });
  const updateJob = useMutation({ mutationFn: updateStarRocksDeploymentJob });
  const deleteJob = useMutation({ mutationFn: deleteStarRocksDeploymentJob });
  const deployJob = useMutation({ mutationFn: deployStarRocksDeploymentJob });
  const syncJob = useMutation({ mutationFn: syncStarRocksDeploymentJobStatus });
  const syncAllJobs = useMutation({ mutationFn: syncAllStarRocksDeploymentJobStatus });
  const dropJob = useMutation({ mutationFn: dropStarRocksDeploymentJob });
  const [actionMenuKey, setActionMenuKey] = useState<string | null>(null);
  const actionMenuTriggerRef = useRef<HTMLElement | null>(null);
  const [keyword, setKeyword] = useState('');
  const [groupFilter, setGroupFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const jobListParams = useMemo(() => ({
    isPager: 1,
    page,
    size: pageSize,
    keyword: keyword.trim() || undefined,
    group: groupFilter === 'all' ? undefined : groupFilter,
  }), [groupFilter, keyword, page, pageSize]);
  const jobs = useQuery({
    queryKey: starRocksDeploymentJobsQueryKey(jobListParams),
    queryFn: () => listStarRocksDeploymentJobs(jobListParams),
    refetchOnMount: 'always',
  });
  const groupOptions = useQuery({ queryKey: ['starrocks-deployment-job-groups'], queryFn: listStarRocksDeploymentGroups });
  const rows = jobs.data?.list ?? [];
  const total = jobs.data?.pagination?.total ?? rows.length;
  const pageCount = Math.max(1, jobs.data?.pagination?.pages ?? Math.ceil(total / pageSize));
  const currentPage = Math.min(page, pageCount);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<StarRocksDeploymentJob | null>(null);
  const [pendingDeployJob, setPendingDeployJob] = useState<StarRocksDeploymentJob | null>(null);
  const [pendingDropJob, setPendingDropJob] = useState<StarRocksDeploymentJob | null>(null);
  const [pendingDeleteJob, setPendingDeleteJob] = useState<StarRocksDeploymentJob | null>(null);
  const [viewingJob, setViewingJob] = useState<StarRocksDeploymentJob | null>(null);
  const [selectedConnectionId, setSelectedConnectionId] = useState('');
  const [form, setForm] = useState<StarRocksDeploymentJobForm>(emptyDeploymentJobForm);
  const saving = createJob.isPending || updateJob.isPending || deleteJob.isPending || deployJob.isPending || syncJob.isPending || syncAllJobs.isPending || dropJob.isPending;
  const groups = groupOptions.data ?? [];
  const contextConnectionId = selectedConnection?.id;
  const jobsFetching = jobs.isFetching;
  const jobsLoading = jobs.isLoading;
  const onJobsRefetch = jobs.refetch;

  function refetchJobsAndGroups() {
    return Promise.all([jobs.refetch(), groupOptions.refetch()]);
  }

  function resetForm() {
    setForm(emptyDeploymentJobForm);
  }

  function openCreate() {
    resetForm();
    setCreateOpen(true);
  }

  function openEdit(job: StarRocksDeploymentJob) {
    setForm({
      jobName: job.jobName ?? '',
      groupName: job.groupName ?? '',
      sortOrder: job.sortOrder ?? 100,
      objectType: job.objectType ?? 'MATERIALIZED_VIEW',
      databaseName: job.databaseName ?? 'scm',
      sqlContent: job.sqlContent ?? '',
      status: job.status ?? 'ACTIVE',
      description: job.description ?? '',
    });
    setEditingJob(job);
  }

  function openDeploy(job: StarRocksDeploymentJob) {
    const targets = deployableStarRocksConnections(job, connections);
    if (!targets.length) {
      toast.error(`StarRocks 部署作业「${job.jobName ?? ''}」已部署到全部连接，请先卸载目标连接后再重新部署`);
      return;
    }
    setPendingDeployJob(job);
    setSelectedConnectionId(String(targets[0]?.id ?? ''));
  }

  function openDrop(job: StarRocksDeploymentJob) {
    const deployed = starRocksDeploymentsNeedingCleanup(job, contextConnectionId);
    setPendingDropJob(job);
    setSelectedConnectionId(String(deployed[0]?.connectionId ?? ''));
  }

  async function handleCreate() {
    try {
      await createJob.mutateAsync(form);
      toast.success(`StarRocks 部署作业「${form.jobName}」已添加`);
      setCreateOpen(false);
      resetForm();
      await refetchJobsAndGroups();
    } catch (error) {
      toast.error(getErrorMessage(error, '添加 StarRocks 部署作业失败'));
    }
  }

  async function handleUpdate() {
    if (!editingJob?.id) return;
    try {
      await updateJob.mutateAsync({ id: editingJob.id, data: form });
      toast.success(`StarRocks 部署作业「${form.jobName}」已更新`);
      setEditingJob(null);
      resetForm();
      await refetchJobsAndGroups();
    } catch (error) {
      toast.error(getErrorMessage(error, '更新 StarRocks 部署作业失败'));
    }
  }

  async function handleDelete() {
    if (!pendingDeleteJob?.id) return;
    try {
      await deleteJob.mutateAsync(pendingDeleteJob.id);
      toast.success(`StarRocks 部署作业「${pendingDeleteJob.jobName ?? ''}」已删除`);
      setPendingDeleteJob(null);
      if (rows.length === 1 && page > 1) {
        setPage(page - 1);
        await groupOptions.refetch();
      } else {
        await refetchJobsAndGroups();
      }
    } catch (error) {
      toast.error(getErrorMessage(error, '删除 StarRocks 部署作业失败'));
    }
  }

  async function handleDeploy() {
    const jobId = pendingDeployJob?.id;
    const connectionId = Number(selectedConnectionId);
    if (!jobId || !connectionId) return;
    const connection = deployableStarRocksConnections(pendingDeployJob, connections).find((item) => item.id === connectionId);
    if (!connection) {
      toast.error('该 StarRocks 部署作业已部署到所选连接，请先卸载后再重新部署');
      return;
    }
    try {
      const ok = await deployJob.mutateAsync({ jobId, connectionId });
      await onJobsRefetch();
      if (ok) {
        toast.success(`StarRocks 部署作业「${pendingDeployJob?.jobName ?? ''}」已部署到 ${connection.connectionName ?? 'StarRocks'}`);
        setPendingDeployJob(null);
        return;
      }
      toast.error(`StarRocks 部署作业「${pendingDeployJob?.jobName ?? ''}」部署失败`);
    } catch (error) {
      await onJobsRefetch();
      toast.error(getErrorMessage(error, '部署 StarRocks 作业失败'));
    }
  }

  async function handleSyncJobDeploymentStatus(job: StarRocksDeploymentJob) {
    if (!job.id) return;
    try {
      await syncJob.mutateAsync(job.id);
      await onJobsRefetch();
      toast.success(`StarRocks 部署作业「${job.jobName ?? ''}」部署状态已同步`);
    } catch (error) {
      await onJobsRefetch();
      toast.error(getErrorMessage(error, '同步 StarRocks 部署状态失败'));
    }
  }

  async function handleSyncAllJobDeploymentStatus() {
    try {
      const result = await syncAllJobs.mutateAsync();
      await onJobsRefetch();
      if (result.failed) {
        toast.warning(`StarRocks 状态同步完成：成功 ${result.succeeded ?? 0}，失败 ${result.failed}`);
      } else {
        toast.success(`全部 StarRocks 部署作业状态已同步，共 ${result.succeeded ?? 0} 个`);
      }
    } catch (error) {
      await onJobsRefetch();
      toast.error(getErrorMessage(error, '一键同步 StarRocks 部署状态失败'));
    }
  }

  async function handleDrop() {
    const jobId = pendingDropJob?.id;
    const connectionId = Number(selectedConnectionId);
    if (!jobId || !connectionId) return;
    try {
      const ok = await dropJob.mutateAsync({ jobId, connectionId });
      await onJobsRefetch();
      if (ok) {
        toast.success(`StarRocks 部署作业「${pendingDropJob?.jobName ?? ''}」已卸载`);
        setPendingDropJob(null);
        return;
      }
      toast.error(`StarRocks 部署作业「${pendingDropJob?.jobName ?? ''}」卸载失败`);
    } catch (error) {
      await onJobsRefetch();
      toast.error(getErrorMessage(error, '卸载 StarRocks 部署失败'));
    }
  }

  return (
    <div className="min-w-0 bg-white">
      <div className="flex flex-col gap-3 border-b border-border-subtle p-4 md:flex-row md:items-center md:justify-between">
        <div className="relative max-w-sm flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={keyword}
            onChange={(event) => {
              setKeyword(event.target.value);
              setPage(1);
            }}
            placeholder="搜索作业名称、分组、SQL"
            className="h-9 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-sm placeholder-slate-400 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={saving || !rows.length} onClick={() => void handleSyncAllJobDeploymentStatus()}>
            <RefreshCw className={`h-3.5 w-3.5 ${syncAllJobs.isPending || jobsFetching ? 'animate-spin' : ''}`} />
            一键同步状态
          </Button>
          <DeploymentJobImportButton disabled={saving} onImport={(contents) => {
            setForm(importStarRocksJob(contents));
            setCreateOpen(true);
            toast.info('已读取配置，请确认作业名称、目标数据库和 SQL 后添加');
          }} />
          <Button size="sm" variant="primary" onClick={openCreate}>添加部署作业</Button>
        </div>
      </div>
      <div className="min-h-0 overflow-x-auto">
        <div className="min-w-[1280px]">
          <div className={`grid ${deploymentJobsGridColumns} items-center gap-4 border-b border-border-subtle bg-slate-50/70 px-5 py-2 text-xs font-semibold text-slate-500`}>
            <span>作业</span>
            <ColumnFilterHeader
              activeValue={groupFilter}
              label="分组"
              onChange={(value) => {
                setGroupFilter(value);
                setPage(1);
              }}
              options={[
                { key: 'all', label: '全部' },
                ...groups.map((group) => ({ key: group, label: group })),
              ]}
            />
            <span>类型</span>
            <span>目标库</span>
            <span>启用状态</span>
            <span>部署状态</span>
            <span>创建人 / 创建时间</span>
            <span>更新人 / 更新时间</span>
            <span className="text-right">操作</span>
          </div>
          {jobsLoading ? (
            <div className="px-5 py-12 text-center text-sm font-medium text-slate-400">正在加载 StarRocks 部署作业...</div>
          ) : rows.length ? rows.map((row) => {
            const deployments = contextConnectionId ? starRocksDeploymentsForConnection(row, contextConnectionId) : (row.deployments ?? []);
            const hasDeployableConnection = deployableStarRocksConnections(row, connections).length > 0;
            const hasActiveDeployment = contextConnectionId
              ? activeStarRocksDeploymentsForConnection(row, contextConnectionId).length > 0
              : activeStarRocksDeployments(row).length > 0;
            const hasActiveDeploymentAnywhere = activeStarRocksDeployments(row).length > 0;
            const hasDeploymentNeedingCleanup = hasStarRocksDeploymentsNeedingCleanup(row);
            const hasDeploymentNeedingCleanupForContext = starRocksDeploymentsNeedingCleanup(row, contextConnectionId).length > 0;
            const hasDeploymentRecords = (row.deployments ?? []).length > 0;
            return (
              <div
                key={row.id ?? row.jobName}
                className={`grid cursor-pointer ${deploymentJobsGridColumns} items-center gap-4 border-b border-border-subtle px-5 py-3 last:border-b-0 text-sm transition hover:bg-slate-50`}
                onClick={() => openEdit(row)}
              >
                <div className="min-w-0">
                  <Tooltip asChild content={row.jobName}><div className="break-words font-bold text-slate-900">{row.jobName}</div></Tooltip>
                  <Tooltip asChild content={row.description || sqlPreview(row.sqlContent)}><div className="mt-1 break-words text-xs font-medium text-slate-400">{row.description || sqlPreview(row.sqlContent)}</div></Tooltip>
                </div>
                <Tooltip asChild content={row.groupName || '-'}><span className="break-words text-slate-600">{row.groupName || '-'}</span></Tooltip>
                <span><StarRocksObjectTypeBadge type={row.objectType} /></span>
                <Tooltip asChild content={row.databaseName || '-'}><span className="break-words text-slate-600">{row.databaseName || '-'}</span></Tooltip>
                <span><StarRocksJobStatusBadge status={row.status} /></span>
                <span><StarRocksDeploymentSummary deployments={deployments} /></span>
                <div className="min-w-0">
                  <Tooltip asChild content={row.creatorName}><div className="truncate text-xs font-medium text-slate-600">{row.creatorName || '-'}</div></Tooltip>
                  <Tooltip asChild content={formatDateTime(row.createdAt)}><div className="truncate text-xs text-slate-500">{formatDateTime(row.createdAt)}</div></Tooltip>
                </div>
                <div className="min-w-0">
                  <Tooltip asChild content={row.updaterName}><div className="truncate text-xs font-medium text-slate-600">{row.updaterName || '-'}</div></Tooltip>
                  <Tooltip asChild content={formatDateTime(row.updatedAt)}><div className="truncate text-xs text-slate-500">{formatDateTime(row.updatedAt)}</div></Tooltip>
                </div>
                <div className="flex justify-end gap-2" onClick={(event) => event.stopPropagation()}>
                  <ResourceActionButton disabled={saving || row.status === 'INACTIVE' || !hasDeployableConnection} label={hasDeployableConnection ? '部署' : '已部署到全部连接'} onClick={() => openDeploy(row)}><Rocket className="h-3.5 w-3.5" /></ResourceActionButton>
                  <ResourceActionButton disabled={saving} label="编辑" onClick={() => openEdit(row)}><Pencil className="h-3.5 w-3.5" /></ResourceActionButton>
                  <ResourceActionButton label="更多操作" aria-haspopup="menu" aria-expanded={actionMenuKey === String(row.id ?? row.jobName)} onClick={(event) => {
                    actionMenuTriggerRef.current = event.currentTarget;
                    const key = String(row.id ?? row.jobName);
                    setActionMenuKey(actionMenuKey === key ? null : key);
                  }}><MoreHorizontal className="h-3.5 w-3.5" /></ResourceActionButton>
                  <FloatingMenu align="end" role="menu" aria-label="部署作业操作" width={192} className="overflow-hidden py-1"
                    triggerRef={actionMenuTriggerRef} open={actionMenuKey === String(row.id ?? row.jobName)} onClose={() => setActionMenuKey(null)}>
                    {[
                      {
                        label: row.objectType === 'DDL' ? 'DDL 不支持卸载' : hasActiveDeployment ? '卸载' : hasDeploymentNeedingCleanupForContext ? '清理失败部署' : '无待卸载部署',
                        icon: Unplug,
                        disabled: saving || !hasDeploymentNeedingCleanupForContext || row.objectType === 'DDL',
                        run: () => openDrop(row),
                      },
                      { label: '同步状态', icon: RefreshCw, disabled: saving || !hasDeploymentRecords, run: () => { void handleSyncJobDeploymentStatus(row); } },
                      { label: '部署详情', icon: ListTree, disabled: !deployments.length, run: () => setViewingJob(row) },
                      { label: '导出作业', icon: Download, disabled: false, run: () => {
                        try { exportStarRocksJob(row); }
                        catch (error) { toast.error(getErrorMessage(error, '导出部署作业失败')); }
                      } },
                      {
                        label: hasActiveDeploymentAnywhere ? '已部署不能删除' : hasDeploymentNeedingCleanup ? '先清理失败记录' : '删除',
                        icon: Trash2,
                        disabled: saving || hasDeploymentNeedingCleanup,
                        danger: true,
                        run: () => setPendingDeleteJob(row),
                      },
                    ].map((action) => (
                      <button key={action.label} type="button" role="menuitem" disabled={action.disabled}
                        className={`flex h-8 w-full items-center gap-2 px-3 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-45 ${action.danger ? 'text-rose-600 hover:bg-rose-50' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'}`}
                        onClick={() => { setActionMenuKey(null); action.run(); }}>
                        <action.icon className="h-3.5 w-3.5" />{action.label}
                      </button>
                    ))}
                  </FloatingMenu>
                </div>
              </div>
            );
          }) : (
            <div className="px-5 py-12 text-center text-sm font-medium text-slate-400">
              {rows.length === 0 ? '暂无 StarRocks 部署作业。' : '没有匹配的部署作业'}
            </div>
          )}
        </div>
      </div>
      <TablePagination
        disabled={jobsFetching || saving}
        end={Math.min(currentPage * pageSize, total)}
        onPageChange={setPage}
        onPageSizeChange={(size) => {
          setPage(1);
          setPageSize(size);
        }}
        page={currentPage}
        pageCount={pageCount}
        pageSize={pageSize}
        start={total === 0 ? 0 : (currentPage - 1) * pageSize + 1}
        total={total}
      />
      <StarRocksDeploymentJobModal disabled={saving} form={form} onFormChange={setForm} onOpenChange={setCreateOpen} onSubmit={handleCreate} open={createOpen} submitLabel="添加" title="添加 StarRocks 部署作业" />
      <StarRocksDeploymentJobModal disabled={saving} form={form} onFormChange={setForm} onOpenChange={(open) => { if (!open) setEditingJob(null); }} onSubmit={handleUpdate} open={Boolean(editingJob)} submitLabel="保存" title={`编辑 ${editingJob?.jobName ?? ''}`} />
      <StarRocksDeployModal connections={deployableStarRocksConnections(pendingDeployJob, connections)} disabled={saving} job={pendingDeployJob} onClose={() => setPendingDeployJob(null)} onConnectionChange={setSelectedConnectionId} onSubmit={handleDeploy} selectedConnectionId={selectedConnectionId} />
      <StarRocksDropModal deployments={contextConnectionId ? activeStarRocksDeploymentsForConnection(pendingDropJob, contextConnectionId) : activeStarRocksDeployments(pendingDropJob)} disabled={saving} job={pendingDropJob} onClose={() => setPendingDropJob(null)} onConnectionChange={setSelectedConnectionId} onSubmit={handleDrop} selectedConnectionId={selectedConnectionId} />
      <StarRocksDeploymentDetailsModal job={viewingJob} onClose={() => setViewingJob(null)} />
      <ConfirmModal confirmLabel="删除" description={`删除后将移除 StarRocks 部署作业「${pendingDeleteJob?.jobName ?? ''}」。`} onClose={() => setPendingDeleteJob(null)} onConfirm={handleDelete} open={Boolean(pendingDeleteJob)} title="删除 StarRocks 部署作业" tone="danger" />
    </div>
  );
}

function StarRocksDeploymentJobModal({
  disabled,
  form,
  onFormChange,
  onOpenChange,
  onSubmit,
  open,
  submitLabel,
  title,
}: {
  disabled?: boolean;
  form: StarRocksDeploymentJobForm;
  onFormChange: (form: StarRocksDeploymentJobForm) => void;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  open: boolean;
  submitLabel: string;
  title: string;
}) {
  const canSubmit = Boolean(form.jobName.trim() && form.databaseName.trim() && form.sqlContent.trim());
  const handleFormatSql = async () => {
    const normalized = form.sqlContent.replace(/\r\n/g, '\n').trim();
    if (!normalized) return;
    try {
      const { format } = await import('sql-formatter');
      onFormChange({ ...form, sqlContent: format(normalized, { language: 'sql', keywordCase: 'upper', linesBetweenQueries: 2, tabWidth: 2 }) });
    } catch {
      toast.error('SQL 格式化失败，请检查脚本语法');
    }
  };

  return (
    <Modal disabled={disabled} size="xl" submitDisabled={disabled || !canSubmit} onOpenChange={onOpenChange} open={open} submitLabel={submitLabel} title={title} onSubmit={onSubmit}>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="作业名称" value={form.jobName} onChange={(event) => onFormChange({ ...form, jobName: event.target.value })} placeholder="ads_wms_stock_pool_mv" required error={open && !form.jobName.trim() ? '请输入作业名称' : undefined} />
        <SelectField
          label="对象类型"
          disabled={disabled}
          required
          value={form.objectType}
          onValueChange={(value) => onFormChange({ ...form, objectType: value })}
          options={[
            { label: '物化视图', value: 'MATERIALIZED_VIEW' },
            { label: '表', value: 'TABLE' },
            { label: '视图', value: 'VIEW' },
            { label: 'DDL 脚本', value: 'DDL' },
          ]}
        />
        <Field label="目标库" value={form.databaseName} onChange={(event) => onFormChange({ ...form, databaseName: event.target.value })} placeholder="scm" required error={open && !form.databaseName.trim() ? '请输入目标库' : undefined} />
        <Field label="分组" value={form.groupName} onChange={(event) => onFormChange({ ...form, groupName: event.target.value })} placeholder="wms / crm / sap" />
        <Field label="排序" type="number" value={form.sortOrder} onChange={(event) => onFormChange({ ...form, sortOrder: Number(event.target.value) })} placeholder="100" />
        <SelectField
          label="RayFlow 部署作业状态"
          disabled={disabled}
          hint="停用只阻止后续通过 RayFlow 部署此作业，不会暂停已部署物化视图的刷新。"
          required
          value={form.status}
          onValueChange={(value) => onFormChange({ ...form, status: value })}
          options={[
            { label: '启用', value: 'ACTIVE' },
            { label: '停用', value: 'INACTIVE' },
          ]}
        />
        <div className="md:col-span-2">
          <Field label="描述" value={form.description} onChange={(event) => onFormChange({ ...form, description: event.target.value })} placeholder="例如：实时库存视图" />
        </div>
        <div className="md:col-span-2">
          <div className="mb-1.5 flex items-center justify-between gap-3">
            <label className="text-sm font-medium text-foreground">StarRocks SQL <span className="text-red-600">*</span></label>
            <Button size="sm" variant="secondary" disabled={disabled || !form.sqlContent.trim()} onClick={() => void handleFormatSql()}>
              <WandSparkles className="mr-1.5 size-3.5" />格式化
            </Button>
          </div>
          <div className={`overflow-hidden rounded-lg border bg-background ${open && !form.sqlContent.trim() ? 'border-red-500' : 'border-border'}`}>
            <CodeMirror
              value={form.sqlContent}
              height="360px"
              placeholder="输入 StarRocks SQL…"
              extensions={[sql(), starRocksSqlEditorTheme]}
              onChange={(value) => onFormChange({ ...form, sqlContent: value })}
              basicSetup={{ lineNumbers: true, foldGutter: true, highlightActiveLine: true, bracketMatching: true, closeBrackets: true }}
            />
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">格式化会整理缩进和关键字大小写；部署时按顺序执行 SQL，且同一作业已部署的连接不会再次出现在部署目标中。</p>
          {open && !form.sqlContent.trim() ? <p className="mt-1 text-xs text-red-600">请输入 StarRocks SQL</p> : null}
        </div>
      </div>
    </Modal>
  );
}

function StarRocksDeployModal({
  connections,
  disabled,
  job,
  onClose,
  onConnectionChange,
  onSubmit,
  selectedConnectionId,
}: {
  connections: StarRocksConnectionResponse[];
  disabled?: boolean;
  job: StarRocksDeploymentJob | null;
  onClose: () => void;
  onConnectionChange: (value: string) => void;
  onSubmit: () => void;
  selectedConnectionId: string;
}) {
  return (
    <Modal
      disabled={disabled}
      onOpenChange={(open) => { if (!open) onClose(); }}
      onSubmit={onSubmit}
      open={Boolean(job)}
      submitDisabled={disabled || !selectedConnectionId}
      submitLabel="部署"
      title={`部署 StarRocks 作业${job?.jobName ? `：${job.jobName}` : ''}`}
    >
      <div className="grid gap-4">
        <SelectField
          label="目标 StarRocks 连接"
          disabled={disabled || !connections.length}
          value={selectedConnectionId}
          onValueChange={onConnectionChange}
          required
          options={connections.filter((connection): connection is StarRocksConnectionResponse & { id: number } => Boolean(connection.id)).map((connection) => ({
            label: `${connection.connectionName ?? 'StarRocks'} · ${connection.feAddress ?? '-'}:${connection.queryPort ?? 9030}`,
            value: String(connection.id),
          }))}
        />
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold leading-5 text-amber-800">
          部署会在所选 StarRocks 连接执行作业 SQL。该作业已部署的连接不会出现在这里。
        </div>
      </div>
    </Modal>
  );
}

function StarRocksDropModal({
  deployments,
  disabled,
  job,
  onClose,
  onConnectionChange,
  onSubmit,
  selectedConnectionId,
}: {
  deployments: Array<StarRocksDeploymentRecord & { connectionId: number }>;
  disabled?: boolean;
  job: StarRocksDeploymentJob | null;
  onClose: () => void;
  onConnectionChange: (value: string) => void;
  onSubmit: () => void;
  selectedConnectionId: string;
}) {
  const selectedDeployment = deployments.find((deployment) => String(deployment.connectionId) === selectedConnectionId);

  return (
    <Modal
      disabled={disabled}
      onOpenChange={(open) => { if (!open) onClose(); }}
      onSubmit={onSubmit}
      open={Boolean(job)}
      submitDisabled={disabled || !selectedConnectionId}
      submitClassName="bg-red-600 text-white hover:bg-red-700"
      submitLabel="卸载"
      title={`卸载 StarRocks 部署${job?.jobName ? `：${job.jobName}` : ''}`}
    >
      <div className="grid gap-4">
        <SelectField
          label="要卸载的部署目标"
          disabled={disabled || !deployments.length}
          value={selectedConnectionId}
          onValueChange={onConnectionChange}
          required
          options={deployments.map((deployment) => ({
            label: `${deployment.connectionName ?? deployment.feAddress ?? '未知连接'} · ${starRocksDeploymentStatusLabel(deployment.deploymentStatus)}`,
            value: String(deployment.connectionId),
          }))}
        />
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold leading-5 text-red-800">
          卸载会删除所选 StarRocks 连接上的对象「{selectedDeployment?.objectName ?? job?.jobName ?? ''}」，不会删除 RayFlow 内的部署作业。
        </div>
      </div>
    </Modal>
  );
}

function StarRocksDeploymentDetailsModal({ job, onClose }: { job: StarRocksDeploymentJob | null; onClose: () => void }) {
  const deployments = job?.deployments ?? [];

  return (
    <Modal
      onOpenChange={(open) => { if (!open) onClose(); }}
      open={Boolean(job)}
      showSubmit={false}
      size="wide"
      title={`部署详情${job?.jobName ? `：${job.jobName}` : ''}`}
    >
      {!deployments.length ? (
        <div className="rounded-lg border border-border-subtle px-4 py-8 text-center text-sm font-semibold text-muted-foreground">该 StarRocks 部署作业还没有部署记录。</div>
      ) : (
        <div className="grid gap-3">
          {deployments.map((deployment) => (
            <div key={deployment.id ?? `${deployment.connectionId}-${deployment.objectName}`} className="rounded-xl border border-border-subtle bg-white p-4 shadow-sm">
              <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                <div className="min-w-0">
                  <div className="break-words text-sm font-bold text-slate-900">{deployment.connectionName ?? '未知连接'}</div>
                  <div className="mt-1 break-all text-xs font-semibold text-slate-500">{deployment.feAddress ? `${deployment.feAddress}:${deployment.queryPort ?? 9030}` : '-'}</div>
                </div>
                <StarRocksDeploymentStatusBadge status={deployment.deploymentStatus} />
              </div>
              <div className="mt-3 grid gap-3 md:grid-cols-4">
                <InfoTile label="对象名称" value={deployment.objectName ?? job?.jobName ?? '-'} />
                <InfoTile label="部署时间" value={formatDateTime(deployment.deployedAt)} />
                <InfoTile label="检测时间" value={formatDateTime(deployment.checkedAt)} />
                <InfoTile label="更新时间" value={formatDateTime(deployment.updatedAt)} />
              </div>
              {deployment.lastError ? (
                <div className="mt-3 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-xs font-semibold leading-5 text-red-700">
                  {deployment.lastError}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

function StarRocksDeploymentSummary({ deployments }: { deployments: StarRocksDeploymentRecord[] }) {
  if (!deployments.length) {
    return <span className="text-xs font-semibold text-slate-400">未部署</span>;
  }
  const statusGroups = new Map<string, { status?: string; count: number }>();
  for (const deployment of deployments) {
    const label = starRocksDeploymentStatusLabel(deployment.deploymentStatus);
    const current = statusGroups.get(label);
    statusGroups.set(label, { status: deployment.deploymentStatus, count: (current?.count ?? 0) + 1 });
  }
  const deploymentDetails = deployments.map((deployment) => `${deployment.connectionName ?? deployment.feAddress ?? '未知连接'}：${starRocksDeploymentStatusLabel(deployment.deploymentStatus)}`).join('\n');
  return (
    <div className="flex min-w-0 items-center gap-1 overflow-hidden whitespace-nowrap">
      {[...statusGroups.entries()].map(([label, group]) => (
        <Tooltip key={label} asChild content={deploymentDetails}>
          <span className="inline-flex shrink-0 items-center gap-1"><StarRocksDeploymentStatusBadge status={group.status} />{group.count > 1 ? <span className="text-[10px] font-bold text-slate-500">×{group.count}</span> : null}</span>
        </Tooltip>
      ))}
    </div>
  );
}

function StarRocksDeploymentStatusBadge({ status }: { status?: string }) {
  const normalized = (status ?? '').toUpperCase();
  const className = normalized === 'DEPLOYED'
    ? 'border-blue-200 bg-blue-50 text-blue-700'
    : normalized === 'FAILED'
      ? 'border-red-200 bg-red-50 text-red-700'
      : normalized === 'UNINSTALLED'
        ? 'border-slate-200 bg-slate-50 text-slate-600'
        : 'border-amber-200 bg-amber-50 text-amber-700';
  return <span className={`inline-flex w-fit rounded-full border px-2 py-0.5 text-[11px] font-bold ${className}`}>{starRocksDeploymentStatusLabel(status)}</span>;
}

function StarRocksJobStatusBadge({ status }: { status?: string }) {
  const normalized = (status ?? '').toUpperCase();
  if (normalized === 'ACTIVE') {
    return <Badge tone="success" className="font-semibold">启用</Badge>;
  }
  if (normalized === 'INACTIVE') {
    return <Badge tone="neutral" className="font-semibold">停用</Badge>;
  }
  return <Badge tone="warning" className="font-semibold">{status || '未知'}</Badge>;
}

function StarRocksObjectTypeBadge({ type }: { type?: string }) {
  const normalized = (type ?? '').toUpperCase();
  const className = normalized === 'MATERIALIZED_VIEW'
    ? 'border-purple-200 bg-purple-50 text-purple-700'
    : normalized === 'TABLE'
      ? 'border-blue-200 bg-blue-50 text-blue-700'
      : normalized === 'VIEW'
        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
        : 'border-slate-200 bg-slate-50 text-slate-600';
  return <span className={`inline-flex w-fit rounded-full border px-2 py-0.5 text-[11px] font-bold ${className}`}>{starRocksObjectTypeLabel(type)}</span>;
}

function InfoTile({ label, value }: { label: string; value?: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-border-subtle bg-slate-50 px-3 py-2">
      <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-1 break-all text-xs font-semibold text-slate-600">{value || '-'}</div>
    </div>
  );
}

function starRocksDeploymentStatusLabel(status?: string) {
  const normalized = (status ?? '').toUpperCase();
  if (normalized === 'DEPLOYED') return '已部署';
  if (normalized === 'FAILED') return '失败';
  if (normalized === 'UNINSTALLED') return '已卸载';
  if (normalized === 'DRAFT') return '未部署';
  return status || '未知';
}

function starRocksObjectTypeLabel(type?: string) {
  const normalized = (type ?? '').toUpperCase();
  if (normalized === 'MATERIALIZED_VIEW') return '物化视图';
  if (normalized === 'TABLE') return '表';
  if (normalized === 'VIEW') return '视图';
  if (normalized === 'DDL') return 'DDL';
  return type || '-';
}

function sqlPreview(sql?: string) {
  return (sql ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('--'))
    .join(' ')
    .replace(/\s+/g, ' ')
    .slice(0, 120);
}
