'use client';

import { type MouseEvent as ReactMouseEvent, type ReactNode, useCallback, useMemo, useState } from 'react';
import { Activity, ChevronDown, ChevronRight, Columns3, Database, DatabaseZap, Eye, FileClock, FileText, Layers3, ListTree, Pencil, Play, RefreshCw, Rocket, Search, Table2, Trash2, Unplug } from 'lucide-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  type StarRocksConnectionRequest,
  type StarRocksConnectionResponse,
  type StarRocksObjectDefinitionResponse,
  useCheckStarRocksConnection,
  useCreateStarRocksConnection,
  useDeleteStarRocksConnection,
  useExecuteStarRocksQuery,
  useGetStarRocksObjectDefinition,
  useGetStarRocksObjectSchema,
  useListStarRocksCatalogs,
  useListStarRocksConnections,
  useListStarRocksDatabases,
  useListStarRocksObjectPartitions,
  useListStarRocksObjects,
  usePreviewStarRocksObject,
  useUpdateStarRocksConnection,
} from '@/shared/api';
import { Button, ConfirmModal, Field, Modal, Textarea, Tooltip } from '@/components/ui';
import { ColumnFilterHeader } from '@/components/data-display/table-column-controls';
import { TablePagination } from '@/components/data-display/table-shell';
import { ConnectionStatusBadge } from '@/features/resource-center/components/connection-status-badge';
import { ResourceActionButton } from '@/features/resource-center/components/resource-action-button';
import { ObjectTable, SimpleTable } from '@/features/resource-center/components/resource-data-table';
import { ResourcePanelSkeleton } from '@/features/resource-center/components/resource-panel-skeleton';
import { useAutoCheckUntestedConnections } from '@/features/resource-center/hooks/use-auto-check-untested-connections';
import { StarRocksSqlCommandPanel } from '@/features/resource-center/components/starrocks-operation-ui';
import { StarRocksObjectOperationsPanel } from '@/features/resource-center/components/starrocks-object-operations';
import {
  connectionStatusLabel,
  emptyStarRocksForm,
  normalizeStarRocksForm,
} from '@/features/resource-center/lib/resource-center-forms';
import { buildStarRocksQuickCommands, buildStarRocksRefreshHistorySql, buildStarRocksRefreshTaskNameSql, extractStarRocksObjectComment, extractStarRocksTaskNames, objectTypeLabel, sortStarRocksPartitionRows, stringifyPartitionValue } from '@/features/resource-center/lib/starrocks-browser-utils';
import { getErrorMessage } from '@/lib/error-message';
import { cn } from '@/lib/utils';
import { customFetch } from '@/shared/api/client';
import { toast } from 'sonner';

const STARROCKS_PREVIEW_LIMIT = 100;

interface StarRocksDeploymentRecord {
  id?: number;
  jobId?: number;
  connectionId?: number;
  connectionName?: string;
  feAddress?: string;
  queryPort?: number;
  objectName?: string;
  deploymentStatus?: string;
  lastError?: string;
  deployedAt?: string;
  checkedAt?: string;
  updatedAt?: string;
}

interface StarRocksDeploymentJob {
  id?: number;
  jobName?: string;
  groupName?: string;
  sortOrder?: number;
  objectType?: string;
  databaseName?: string;
  sqlContent?: string;
  status?: string;
  description?: string;
  deployments?: StarRocksDeploymentRecord[];
  createdAt?: string;
  updatedAt?: string;
}

interface StarRocksDeploymentJobForm {
  jobName: string;
  groupName: string;
  sortOrder: number;
  objectType: string;
  databaseName: string;
  sqlContent: string;
  status: string;
  description: string;
}

const emptyDeploymentJobForm: StarRocksDeploymentJobForm = {
  jobName: '',
  groupName: '',
  sortOrder: 100,
  objectType: 'MATERIALIZED_VIEW',
  databaseName: 'scm',
  sqlContent: `CREATE MATERIALIZED VIEW mv_example
REFRESH ASYNC
AS
SELECT 1 AS id`,
  status: 'ACTIVE',
  description: '',
};

const starRocksDeploymentJobsQueryKey = ['starrocks-deployment-jobs'];

function listStarRocksDeploymentJobs() {
  return customFetch<{ list: StarRocksDeploymentJob[] }>('/api/starrocks/deployment-jobs');
}

function createStarRocksDeploymentJob(data: StarRocksDeploymentJobForm) {
  return customFetch('/api/starrocks/deployment-jobs', { method: 'POST', body: JSON.stringify(normalizeDeploymentJobForm(data)) });
}

function updateStarRocksDeploymentJob({ id, data }: { id: number; data: StarRocksDeploymentJobForm }) {
  return customFetch(`/api/starrocks/deployment-jobs/${id}`, { method: 'PUT', body: JSON.stringify(normalizeDeploymentJobForm(data)) });
}

function deleteStarRocksDeploymentJob(id: number) {
  return customFetch(`/api/starrocks/deployment-jobs/${id}`, { method: 'DELETE' });
}

function deployStarRocksDeploymentJob({ jobId, connectionId }: { jobId: number; connectionId: number }) {
  return customFetch<boolean>(`/api/starrocks/deployment-jobs/${jobId}:deploy?connectionId=${connectionId}`, { method: 'POST' });
}

function syncStarRocksDeploymentJobStatus(jobId: number) {
  return customFetch<StarRocksDeploymentJob>(`/api/starrocks/deployment-jobs/${jobId}:sync-deployment-status`, { method: 'POST' });
}

function syncAllStarRocksDeploymentJobStatus() {
  return customFetch<{ list: StarRocksDeploymentJob[] }>('/api/starrocks/deployment-jobs/actions/sync-deployment-status', { method: 'POST' });
}

function dropStarRocksDeploymentJob({ jobId, connectionId }: { jobId: number; connectionId: number }) {
  return customFetch<boolean>(`/api/starrocks/deployment-jobs/${jobId}:drop?connectionId=${connectionId}`, { method: 'POST' });
}

function normalizeDeploymentJobForm(form: StarRocksDeploymentJobForm) {
  return {
    ...form,
    groupName: form.groupName.trim() || undefined,
    jobName: form.jobName.trim(),
    databaseName: form.databaseName.trim() || 'scm',
    sqlContent: form.sqlContent.trim(),
    description: form.description.trim() || undefined,
  };
}

function activeStarRocksDeployments(job: StarRocksDeploymentJob | null) {
  return (job?.deployments ?? []).filter((deployment): deployment is StarRocksDeploymentRecord & { connectionId: number } => (
    Boolean(deployment.connectionId) && (deployment.deploymentStatus ?? '').toUpperCase() === 'DEPLOYED'
  ));
}

function deployableStarRocksConnections(job: StarRocksDeploymentJob | null, connections: StarRocksConnectionResponse[]) {
  const deployedConnectionIds = new Set(activeStarRocksDeployments(job).map((deployment) => deployment.connectionId).filter(Boolean));
  return connections.filter((connection) => connection.id && !deployedConnectionIds.has(connection.id));
}

function starRocksDeploymentsForConnection(job: StarRocksDeploymentJob | null, connectionId?: number) {
  if (!connectionId) return job?.deployments ?? [];
  return (job?.deployments ?? []).filter((deployment) => deployment.connectionId === connectionId);
}

function activeStarRocksDeploymentsForConnection(job: StarRocksDeploymentJob | null, connectionId?: number) {
  return starRocksDeploymentsForConnection(job, connectionId).filter((deployment): deployment is StarRocksDeploymentRecord & { connectionId: number } => (
    Boolean(deployment.connectionId) && (deployment.deploymentStatus ?? '').toUpperCase() === 'DEPLOYED'
  ));
}

export function StarRocksConnectionsPanel() {
  const starrocks = useListStarRocksConnections(undefined, { query: { refetchOnMount: 'always' } });
  const createConnection = useCreateStarRocksConnection();
  const updateConnection = useUpdateStarRocksConnection();
  const deleteConnection = useDeleteStarRocksConnection();
  const checkConnection = useCheckStarRocksConnection();
  const rows = useMemo(() => starrocks.data?.list ?? [], [starrocks.data?.list]);
  const deploymentJobs = useQuery({ queryKey: starRocksDeploymentJobsQueryKey, queryFn: listStarRocksDeploymentJobs, refetchOnMount: 'always' });
  const deploymentRows = useMemo(() => deploymentJobs.data?.list ?? [], [deploymentJobs.data?.list]);
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [detailTab, setDetailTab] = useState<'browser' | 'jobs' | 'sql'>('browser');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingConnection, setEditingConnection] = useState<StarRocksConnectionResponse | null>(null);
  const [detailConnection, setDetailConnection] = useState<StarRocksConnectionResponse | null>(null);
  const [pendingDeleteConnection, setPendingDeleteConnection] = useState<StarRocksConnectionResponse | null>(null);
  const [form, setForm] = useState<StarRocksConnectionRequest>(emptyStarRocksForm);
  const filteredRows = useMemo(() => {
    const normalizedKeyword = keyword.trim().toLowerCase();
    if (!normalizedKeyword) return rows;
    return rows.filter((row) =>
      [row.connectionName, row.feAddress, row.defaultDatabase, row.username, row.status]
        .join(' ')
        .toLowerCase()
        .includes(normalizedKeyword),
    );
  }, [keyword, rows]);
  const total = filteredRows.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const currentPage = Math.min(page, pageCount);
  const paginatedRows = useMemo(
    () => filteredRows.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [currentPage, filteredRows, pageSize],
  );
  const selectedConnection = paginatedRows.find((row) => row.id === selectedId) ?? paginatedRows[0];
  const saving = createConnection.isPending || updateConnection.isPending || deleteConnection.isPending || checkConnection.isPending;
  const initialLoading =
    (!starrocks.data && (starrocks.isLoading || starrocks.isFetching)) ||
    (!deploymentJobs.data && (deploymentJobs.isLoading || deploymentJobs.isFetching));
  const activeConnectionCount = rows.filter((row) => row.status === 'ACTIVE').length;
  const unavailableConnectionCount = rows.filter((row) => ['UNREACHABLE', 'INACTIVE'].includes(row.status ?? '')).length;
  const autoCheckConnection = useCallback(async (connection: StarRocksConnectionResponse) => {
    if (!connection.id) return;
    await checkConnection.mutateAsync({ id: connection.id });
  }, [checkConnection]);
  useAutoCheckUntestedConnections({
    enabled: !initialLoading,
    items: rows,
    onCheck: autoCheckConnection,
    onRefetch: starrocks.refetch,
  });

  function resetForm() {
    setForm(emptyStarRocksForm);
  }

  function openCreate() {
    resetForm();
    setCreateOpen(true);
  }

  function openEdit(connection: StarRocksConnectionResponse) {
    setForm({
      connectionName: connection.connectionName ?? '',
      defaultDatabase: connection.defaultDatabase ?? 'scm',
      feAddress: connection.feAddress ?? '',
      password: '',
      queryPort: connection.queryPort ?? 9030,
      status: connection.status ?? 'ACTIVE',
      username: connection.username ?? '',
    });
    setEditingConnection(connection);
  }

  async function handleCreate() {
    try {
      await createConnection.mutateAsync({ data: normalizeStarRocksForm(form) });
      toast.success(`StarRocks 连接「${form.connectionName}」已添加`);
      setCreateOpen(false);
      resetForm();
      await starrocks.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '添加 StarRocks 连接失败'));
    }
  }

  async function handleUpdate() {
    if (!editingConnection?.id) return;
    try {
      await updateConnection.mutateAsync({ id: editingConnection.id, data: normalizeStarRocksForm(form) });
      toast.success(`StarRocks 连接「${form.connectionName}」已更新`);
      setEditingConnection(null);
      resetForm();
      await starrocks.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '更新 StarRocks 连接失败'));
    }
  }

  async function handleDelete() {
    if (!pendingDeleteConnection?.id) return;
    try {
      await deleteConnection.mutateAsync({ id: pendingDeleteConnection.id });
      toast.success(`StarRocks 连接「${pendingDeleteConnection.connectionName}」已删除`);
      setPendingDeleteConnection(null);
      if (selectedId === pendingDeleteConnection.id) {
        setSelectedId(null);
      }
      await starrocks.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '删除 StarRocks 连接失败'));
    }
  }

  async function handleCheck(connection: StarRocksConnectionResponse) {
    if (!connection.id) return;
    try {
      const ok = await checkConnection.mutateAsync({ id: connection.id });
      await starrocks.refetch();
      if (ok) {
        toast.success(`StarRocks 连接「${connection.connectionName}」连通正常`);
        return;
      }
      toast.error(`StarRocks 连接「${connection.connectionName}」连通失败`);
    } catch (error) {
      await starrocks.refetch();
      toast.error(getErrorMessage(error, '检测 StarRocks 连接失败'));
    }
  }

  return (
    initialLoading ? <ResourcePanelSkeleton /> :
    <div className="grid gap-5">
      <div className="overflow-hidden border border-border-subtle bg-white">
        <div className="flex flex-col gap-3 border-b border-border-subtle bg-gradient-to-br from-slate-50 to-white px-5 py-5 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <DatabaseZap className="h-5 w-5 text-primary" />
              <h3 className="text-lg font-bold text-foreground">StarRocks 管理</h3>
            </div>
            <p className="mt-1 max-w-3xl text-sm font-medium leading-6 text-muted-foreground">
              管理 StarRocks 连接与部署作业，进入连接详情后浏览数据并部署作业。
            </p>
          </div>
          <Button size="sm" variant="primary" className="shrink-0" onClick={openCreate}>添加 StarRocks 连接</Button>
        </div>

        <div className="min-w-0">
          <div className="flex flex-col gap-3 border-b border-border-subtle p-4 md:flex-row md:items-center md:justify-between">
            <div className="relative max-w-sm flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={keyword}
                onChange={(event) => {
                  setKeyword(event.target.value);
                  setSelectedId(null);
                  setPage(1);
                }}
                placeholder="搜索 StarRocks 连接"
                className="h-9 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-sm placeholder-slate-400 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-400">{activeConnectionCount} 可用 · {unavailableConnectionCount} 异常</span>
            </div>
          </div>
          <div className="overflow-hidden">
            <div className="w-full">
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)_minmax(0,0.4fr)_minmax(0,0.8fr)_minmax(0,0.45fr)_11rem] gap-3 bg-slate-50 px-4 py-2.5 text-xs font-bold text-muted-foreground">
                <span>名称</span>
                <span>FE 地址</span>
                <span>端口</span>
                <span>默认库</span>
                <span className="text-right">状态</span>
                <span className="text-right">操作</span>
              </div>
              {paginatedRows.length > 0 ? (
                paginatedRows.map((row) => {
                  const selected = selectedConnection?.id === row.id;
                  return (
                    <div
                      key={row.id}
                      onClick={() => {
                        setSelectedId(row.id ?? null);
                        setDetailConnection(row);
                        setDetailTab('browser');
                      }}
                      className={cn(
                        'grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)_minmax(0,0.4fr)_minmax(0,0.8fr)_minmax(0,0.45fr)_11rem] items-start gap-3 border-t border-border-subtle px-4 py-3 text-left text-sm transition-colors',
                        selected ? 'bg-primary/5' : 'hover:bg-slate-50',
                      )}
                    >
                      <span className="min-w-0 break-words font-bold text-slate-900">{row.connectionName}</span>
                      <span className="min-w-0 break-all text-slate-600">{row.feAddress}</span>
                      <span className="min-w-0 break-words text-slate-600">{row.queryPort}</span>
                      <span className="min-w-0 break-words text-slate-600">{row.defaultDatabase}</span>
                      <span className="text-right"><ConnectionStatusBadge status={connectionStatusLabel(row.status)} /></span>
                      <span className="flex justify-end gap-2">
                        <ResourceActionButton
                          label="详情"
                          onClick={(event) => {
                            event.stopPropagation();
                            setSelectedId(row.id ?? null);
                            setDetailConnection(row);
                            setDetailTab('browser');
                          }}
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </ResourceActionButton>
                        <ResourceActionButton
                          disabled={saving}
                          label="测试连接"
                          onClick={(event) => {
                            event.stopPropagation();
                            void handleCheck(row);
                          }}
                        >
                          <Activity className="h-3.5 w-3.5" />
                        </ResourceActionButton>
                        <ResourceActionButton
                          label="编辑"
                          onClick={(event) => {
                            event.stopPropagation();
                            openEdit(row);
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </ResourceActionButton>
                        <ResourceActionButton
                          tone="danger"
                          label="删除"
                          onClick={(event) => {
                            event.stopPropagation();
                            setPendingDeleteConnection(row);
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </ResourceActionButton>
                      </span>
                    </div>
                  );
                })
              ) : (
                <div className="border-t border-border-subtle px-4 py-10 text-center text-sm font-medium text-muted-foreground">
                  {rows.length === 0 ? '暂无 StarRocks 连接，请添加真实连接。' : '没有匹配的连接'}
                </div>
              )}
            </div>
          </div>
          <TablePagination
            disabled={starrocks.isLoading || starrocks.isFetching || saving}
            end={Math.min(currentPage * pageSize, total)}
            onPageChange={(nextPage) => {
              setSelectedId(null);
              setPage(nextPage);
            }}
            onPageSizeChange={(size) => {
              setSelectedId(null);
              setPage(1);
              setPageSize(size);
            }}
            page={currentPage}
            pageCount={pageCount}
            pageSize={pageSize}
            start={total === 0 ? 0 : (currentPage - 1) * pageSize + 1}
            total={total}
          />
        </div>
      </div>

      <Modal
        bodyClassName="flex min-h-0 flex-col p-0"
        cancelLabel="关闭"
        headerClassName="items-center px-4 py-2.5 sm:px-4"
        size="fullscreen"
        onOpenChange={(open) => {
          if (!open) setDetailConnection(null);
        }}
        open={Boolean(detailConnection)}
        showSubmit={false}
        title={detailConnection?.connectionName ?? 'StarRocks 连接详情'}
        titleExtra={<ConnectionStatusBadge status={connectionStatusLabel(detailConnection?.status)} />}
      >
        <StarRocksBrowserSection
          key={detailConnection?.id ?? 'empty'}
          connection={detailConnection ?? undefined}
          deploymentJobsFetching={deploymentJobs.isFetching}
          deploymentJobsLoading={deploymentJobs.isLoading}
          deploymentRows={deploymentRows}
          mode={detailTab}
          onModeChange={setDetailTab}
          onDeploymentJobsRefetch={deploymentJobs.refetch}
        />
      </Modal>

      <StarRocksFormModal
        form={form}
        onFormChange={setForm}
        onOpenChange={setCreateOpen}
        onSubmit={handleCreate}
        open={createOpen}
        submitLabel="添加"
        title="添加 StarRocks 连接"
        disabled={saving}
      />
      <StarRocksFormModal
        form={form}
        onFormChange={setForm}
        onOpenChange={(open) => {
          if (!open) setEditingConnection(null);
        }}
        onSubmit={handleUpdate}
        open={Boolean(editingConnection)}
        submitLabel="保存"
        title={`编辑 ${editingConnection?.connectionName ?? ''}`}
        disabled={saving}
      />
      <ConfirmModal
        confirmLabel="删除"
        description={`删除后将移除 StarRocks 连接「${pendingDeleteConnection?.connectionName ?? ''}」。`}
        onClose={() => setPendingDeleteConnection(null)}
        onConfirm={handleDelete}
        open={Boolean(pendingDeleteConnection)}
        title="删除 StarRocks 连接"
        tone="danger"
      />
    </div>
  );
}

function StarRocksCompactTabButton({
  active,
  icon,
  label,
  onClick,
}: {
  active: boolean;
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-bold transition ${
        active ? 'bg-white text-primary shadow-sm' : 'text-slate-500 hover:text-slate-800'
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

function StarRocksDeploymentJobsPanel({
  connections,
  jobsFetching,
  jobsLoading,
  onJobsRefetch,
  rows,
  selectedConnection,
}: {
  connections: StarRocksConnectionResponse[];
  jobsFetching?: boolean;
  jobsLoading?: boolean;
  onJobsRefetch: () => Promise<unknown>;
  rows: StarRocksDeploymentJob[];
  selectedConnection?: StarRocksConnectionResponse | null;
}) {
  const createJob = useMutation({ mutationFn: createStarRocksDeploymentJob });
  const updateJob = useMutation({ mutationFn: updateStarRocksDeploymentJob });
  const deleteJob = useMutation({ mutationFn: deleteStarRocksDeploymentJob });
  const deployJob = useMutation({ mutationFn: deployStarRocksDeploymentJob });
  const syncJob = useMutation({ mutationFn: syncStarRocksDeploymentJobStatus });
  const syncAllJobs = useMutation({ mutationFn: syncAllStarRocksDeploymentJobStatus });
  const dropJob = useMutation({ mutationFn: dropStarRocksDeploymentJob });
  const [keyword, setKeyword] = useState('');
  const [groupFilter, setGroupFilter] = useState('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<StarRocksDeploymentJob | null>(null);
  const [pendingDeployJob, setPendingDeployJob] = useState<StarRocksDeploymentJob | null>(null);
  const [pendingDropJob, setPendingDropJob] = useState<StarRocksDeploymentJob | null>(null);
  const [pendingDeleteJob, setPendingDeleteJob] = useState<StarRocksDeploymentJob | null>(null);
  const [viewingJob, setViewingJob] = useState<StarRocksDeploymentJob | null>(null);
  const [selectedConnectionId, setSelectedConnectionId] = useState('');
  const [form, setForm] = useState<StarRocksDeploymentJobForm>(emptyDeploymentJobForm);
  const saving = createJob.isPending || updateJob.isPending || deleteJob.isPending || deployJob.isPending || syncJob.isPending || syncAllJobs.isPending || dropJob.isPending;
  const groups = useMemo(() => Array.from(new Set(rows.map((row) => row.groupName).filter((group): group is string => Boolean(group)))).sort(), [rows]);
  const contextConnectionId = selectedConnection?.id;
  const filteredRows = useMemo(() => {
    const normalizedKeyword = keyword.trim().toLowerCase();
    return rows.filter((row) => {
      const matchesGroup = groupFilter === 'all' || row.groupName === groupFilter;
      const matchesKeyword = !normalizedKeyword || [row.jobName, row.groupName, row.objectType, row.databaseName, row.description, row.sqlContent]
        .join(' ')
        .toLowerCase()
        .includes(normalizedKeyword);
      return matchesGroup && matchesKeyword;
    });
  }, [groupFilter, keyword, rows]);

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
    const deployed = contextConnectionId
      ? activeStarRocksDeploymentsForConnection(job, contextConnectionId)
      : activeStarRocksDeployments(job);
    setPendingDropJob(job);
    setSelectedConnectionId(String(deployed[0]?.connectionId ?? ''));
  }

  async function handleCreate() {
    try {
      await createJob.mutateAsync(form);
      toast.success(`StarRocks 部署作业「${form.jobName}」已添加`);
      setCreateOpen(false);
      resetForm();
      await onJobsRefetch();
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
      await onJobsRefetch();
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
      await onJobsRefetch();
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
      await syncAllJobs.mutateAsync();
      await onJobsRefetch();
      toast.success('全部 StarRocks 部署作业状态已同步');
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
            onChange={(event) => setKeyword(event.target.value)}
            placeholder="搜索作业名称、分组、SQL"
            className="h-9 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-sm placeholder-slate-400 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={saving || !rows.length} onClick={() => void handleSyncAllJobDeploymentStatus()}>
            <RefreshCw className={`h-3.5 w-3.5 ${syncAllJobs.isPending || jobsFetching ? 'animate-spin' : ''}`} />
            一键同步状态
          </Button>
          <Button size="sm" variant="primary" onClick={openCreate}>添加部署作业</Button>
        </div>
      </div>
      <div className="min-h-0 overflow-x-auto">
        <div className="min-w-[1040px]">
          <div className="grid grid-cols-[minmax(16rem,1.5fr)_6rem_6.5rem_7rem_minmax(12rem,1fr)_8rem_14rem] gap-3 bg-slate-50 px-4 py-2.5 text-xs font-bold text-muted-foreground">
            <span>作业</span>
            <ColumnFilterHeader
              activeValue={groupFilter}
              label="分组"
              onChange={setGroupFilter}
              options={[
                { key: 'all', label: '全部' },
                ...groups.map((group) => ({ key: group, label: group })),
              ]}
            />
            <span>类型</span>
            <span>目标库</span>
            <span>部署状态</span>
            <span>更新时间</span>
            <span className="text-right">操作</span>
          </div>
          {jobsLoading ? (
            <div className="border-t border-border-subtle px-4 py-10 text-center text-sm font-medium text-muted-foreground">正在加载 StarRocks 部署作业...</div>
          ) : filteredRows.length ? filteredRows.map((row) => {
            const deployments = contextConnectionId ? starRocksDeploymentsForConnection(row, contextConnectionId) : (row.deployments ?? []);
            const hasDeployableConnection = deployableStarRocksConnections(row, connections).length > 0;
            const hasActiveDeployment = contextConnectionId
              ? activeStarRocksDeploymentsForConnection(row, contextConnectionId).length > 0
              : activeStarRocksDeployments(row).length > 0;
            return (
              <div key={row.id ?? row.jobName} className="grid grid-cols-[minmax(16rem,1.5fr)_6rem_6.5rem_7rem_minmax(12rem,1fr)_8rem_14rem] items-start gap-3 border-t border-border-subtle px-4 py-3 text-sm transition hover:bg-slate-50">
                <div className="min-w-0">
                  <div className="break-words font-bold text-slate-900" title={row.jobName}>{row.jobName}</div>
                  <div className="mt-1 break-words text-xs font-medium text-slate-400" title={row.description || sqlPreview(row.sqlContent)}>{row.description || sqlPreview(row.sqlContent)}</div>
                </div>
                <span className="break-words text-slate-600" title={row.groupName || '-'}>{row.groupName || '-'}</span>
                <span><StarRocksObjectTypeBadge type={row.objectType} /></span>
                <span className="break-words text-slate-600" title={row.databaseName || '-'}>{row.databaseName || '-'}</span>
                <span><StarRocksDeploymentSummary deployments={deployments} /></span>
                <span className="break-words text-xs font-medium text-slate-500" title={formatDateTime(row.updatedAt)}>{formatDateTime(row.updatedAt)}</span>
                <span className="flex justify-end gap-2">
                  <ResourceActionButton disabled={saving || row.status === 'INACTIVE' || !hasDeployableConnection} label={hasDeployableConnection ? '部署' : '已部署到全部连接'} onClick={() => openDeploy(row)}><Rocket className="h-3.5 w-3.5" /></ResourceActionButton>
                  <ResourceActionButton disabled={saving || !hasActiveDeployment || row.objectType === 'DDL'} label={row.objectType === 'DDL' ? 'DDL 不支持卸载' : '卸载'} onClick={() => openDrop(row)}><Unplug className="h-3.5 w-3.5" /></ResourceActionButton>
                  <ResourceActionButton disabled={saving || !deployments.length} label="同步状态" onClick={() => void handleSyncJobDeploymentStatus(row)}><RefreshCw className="h-3.5 w-3.5" /></ResourceActionButton>
                  <ResourceActionButton disabled={!deployments.length} label="部署详情" onClick={() => setViewingJob(row)}><ListTree className="h-3.5 w-3.5" /></ResourceActionButton>
                  <ResourceActionButton disabled={saving} label="编辑" onClick={() => openEdit(row)}><Pencil className="h-3.5 w-3.5" /></ResourceActionButton>
                  <ResourceActionButton disabled={saving || hasActiveDeployment} tone="danger" label={hasActiveDeployment ? '已部署不能删除' : '删除'} onClick={() => setPendingDeleteJob(row)}><Trash2 className="h-3.5 w-3.5" /></ResourceActionButton>
                </span>
              </div>
            );
          }) : (
            <div className="border-t border-border-subtle px-4 py-10 text-center text-sm font-medium text-muted-foreground">
              {rows.length === 0 ? '暂无 StarRocks 部署作业。' : '没有匹配的部署作业'}
            </div>
          )}
        </div>
      </div>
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

  return (
    <Modal disabled={disabled} size="xl" submitDisabled={disabled || !canSubmit} onOpenChange={onOpenChange} open={open} submitLabel={submitLabel} title={title} onSubmit={onSubmit}>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="作业名称" value={form.jobName} onChange={(event) => onFormChange({ ...form, jobName: event.target.value })} placeholder="ads_wms_stock_pool_mv" required error={open && !form.jobName.trim() ? '请输入作业名称' : undefined} />
        <NativeSelectField
          label="对象类型"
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
        <NativeSelectField
          label="作业状态"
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
          <Textarea
            className="min-h-80 font-mono text-xs"
            error={open && !form.sqlContent.trim() ? '请输入 StarRocks SQL' : undefined}
            hint="部署时会将这段 SQL 提交到所选 StarRocks 连接；同一作业已部署的连接不会再次出现在部署目标中。"
            label="StarRocks SQL"
            onChange={(event) => onFormChange({ ...form, sqlContent: event.target.value })}
            required
            value={form.sqlContent}
          />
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
        <NativeSelectField
          label="目标 StarRocks 连接"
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
        <NativeSelectField
          label="要卸载的部署目标"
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
  const visibleDeployments = deployments.slice(0, 2);
  const extraCount = deployments.length - visibleDeployments.length;
  return (
    <div className="grid gap-1">
      {visibleDeployments.map((deployment) => (
        <div key={deployment.id ?? `${deployment.connectionId}-${deployment.objectName}`} className="min-w-0">
          <StarRocksDeploymentStatusBadge status={deployment.deploymentStatus} />
          <div className="mt-0.5 truncate text-[11px] font-semibold text-slate-400" title={deployment.feAddress}>
            {deployment.connectionName ?? deployment.feAddress ?? '未知连接'}
          </div>
        </div>
      ))}
      {extraCount > 0 ? <div className="text-[11px] font-semibold text-slate-400">另有 {extraCount} 个部署</div> : null}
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

function NativeSelectField({
  label,
  onValueChange,
  options,
  required,
  value,
}: {
  label: string;
  onValueChange: (value: string) => void;
  options: Array<{ label: string; value: string }>;
  required?: boolean;
  value: string;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
        {label}
        {required ? <span className="text-rose-500">*</span> : null}
      </span>
      <select className="h-10 w-full rounded-lg border border-border bg-white px-3 text-sm font-semibold text-slate-700 outline-none transition focus:border-primary focus:ring-4 focus:ring-primary/10" value={value} onChange={(event) => onValueChange(event.target.value)}>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  );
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

function formatDateTime(value?: string) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('zh-CN', { hour12: false });
}

function StarRocksBrowserSection({
  connection,
  deploymentJobsFetching,
  deploymentJobsLoading,
  deploymentRows,
  mode,
  onModeChange,
  onDeploymentJobsRefetch,
}: {
  connection?: StarRocksConnectionResponse;
  deploymentJobsFetching?: boolean;
  deploymentJobsLoading?: boolean;
  deploymentRows: StarRocksDeploymentJob[];
  mode: 'browser' | 'jobs' | 'sql';
  onModeChange: (mode: 'browser' | 'jobs' | 'sql') => void;
  onDeploymentJobsRefetch: () => Promise<unknown>;
}) {
  const connectionId = connection?.id ?? 0;
  const [selectedCatalog, setSelectedCatalog] = useState<string | null>(null);
  const [selectedDatabase, setSelectedDatabase] = useState<string | null>(null);
  const [selectedObject, setSelectedObject] = useState('');
  const [autoOpenDone, setAutoOpenDone] = useState(false);
  const [treeWidth, setTreeWidth] = useState(352);
  const [activeDetail, setActiveDetail] = useState<StarRocksDetailTab>('definition');
  const [querySql, setQuerySql] = useState('');
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [refreshHistoryLoadedKey, setRefreshHistoryLoadedKey] = useState('');
  const refreshParams = refreshVersion > 0 ? { refresh: true } : undefined;
  const executeQuery = useExecuteStarRocksQuery();
  const refreshTaskNameQuery = useExecuteStarRocksQuery();
  const refreshHistoryQuery = useExecuteStarRocksQuery();

  const catalogs = useListStarRocksCatalogs(connectionId, refreshParams, {
    query: {
      enabled: Boolean(connectionId),
      retry: false,
    },
  });
  const catalogRows = useMemo(() => catalogs.data ?? [], [catalogs.data]);
  const preferredCatalog = useMemo(() => {
    const defaultCatalog = catalogRows.find((catalog) => catalog.catalogName === 'default_catalog')?.catalogName;
    return defaultCatalog ?? catalogRows[0]?.catalogName ?? '';
  }, [catalogRows]);
  const effectiveSelectedCatalog = selectedCatalog ?? (!autoOpenDone ? preferredCatalog : null);
  const selectedCatalogExists = effectiveSelectedCatalog !== null && catalogRows.some((catalog) => catalog.catalogName === effectiveSelectedCatalog);
  const resolvedCatalog = selectedCatalogExists ? effectiveSelectedCatalog ?? '' : '';
  const catalogAwareParams = resolvedCatalog ? { ...refreshParams, catalogName: resolvedCatalog } : refreshParams;

  const databases = useListStarRocksDatabases(connectionId, catalogAwareParams, {
    query: {
      enabled: Boolean(connectionId && resolvedCatalog),
      retry: false,
    },
  });
  const databaseRows = useMemo(() => databases.data ?? [], [databases.data]);
  const preferredDatabase = useMemo(() => {
    const defaultDatabase = connection?.defaultDatabase?.trim();
    if (!defaultDatabase) return '';
    return databaseRows.find((database) => database.databaseName === defaultDatabase)?.databaseName ?? '';
  }, [connection?.defaultDatabase, databaseRows]);
  const effectiveSelectedDatabase = selectedDatabase ?? (!autoOpenDone ? preferredDatabase || null : null);
  const selectedDatabaseExists = effectiveSelectedDatabase !== null && databaseRows.some((database) => database.databaseName === effectiveSelectedDatabase);
  const resolvedDatabase = effectiveSelectedDatabase === null
    ? ''
    : (selectedDatabaseExists ? effectiveSelectedDatabase : '');

  const objects = useListStarRocksObjects(connectionId, resolvedDatabase, catalogAwareParams, {
    query: {
      enabled: Boolean(connectionId && resolvedDatabase),
      retry: false,
    },
  });
  const objectRows = objects.data ?? [];
  const selectedObjectExists = objectRows.some((object) => object.objectName === selectedObject);
  const resolvedObject = selectedObjectExists ? selectedObject : '';
  const selectedObjectInfo = objectRows.find((object) => object.objectName === resolvedObject);
  const isMaterializedView = selectedObjectInfo?.objectType === 'MATERIALIZED_VIEW';
  const refreshHistoryKey = connectionId && resolvedCatalog && resolvedDatabase && resolvedObject
    ? `${connectionId}:${resolvedCatalog}.${resolvedDatabase}.${resolvedObject}`
    : '';

  const schema = useGetStarRocksObjectSchema(connectionId, resolvedDatabase, resolvedObject, catalogAwareParams, {
    query: {
      enabled: Boolean(connectionId && resolvedDatabase && resolvedObject && activeDetail === 'schema'),
      retry: false,
    },
  });
  const definition = useGetStarRocksObjectDefinition(connectionId, resolvedDatabase, resolvedObject, catalogAwareParams, {
    query: {
      enabled: Boolean(connectionId && resolvedDatabase && resolvedObject && activeDetail === 'definition'),
      retry: false,
    },
  });
  const preview = usePreviewStarRocksObject(connectionId, resolvedDatabase, resolvedObject, { catalogName: resolvedCatalog, limit: STARROCKS_PREVIEW_LIMIT }, {
    query: {
      enabled: Boolean(connectionId && resolvedDatabase && resolvedObject && activeDetail === 'preview'),
      retry: false,
    },
  });
  const partitions = useListStarRocksObjectPartitions(connectionId, resolvedDatabase, resolvedObject, catalogAwareParams, {
    query: {
      enabled: Boolean(connectionId && resolvedDatabase && resolvedObject),
      retry: false,
    },
  });

  if (!connection) {
    return <div className="p-8 text-center text-sm font-medium text-muted-foreground">请选择 StarRocks 连接。</div>;
  }

  const loadingTree = catalogs.isFetching || databases.isFetching || objects.isFetching;
  const detailLoading = (activeDetail === 'definition' && definition.isFetching)
    || (activeDetail === 'schema' && schema.isFetching)
    || (activeDetail === 'partitions' && partitions.isFetching)
    || (activeDetail === 'preview' && preview.isFetching);
  const detailError = catalogs.error
    || (resolvedCatalog ? databases.error : null)
    || (resolvedDatabase ? objects.error : null)
    || (resolvedDatabase && resolvedObject && activeDetail === 'definition' ? definition.error : null)
    || (resolvedDatabase && resolvedObject && activeDetail === 'schema' ? schema.error : null)
    || (resolvedDatabase && resolvedObject && activeDetail === 'partitions' ? partitions.error : null)
    || (resolvedDatabase && resolvedObject && activeDetail === 'preview' ? preview.error : null);
  const currentPreview = preview.data?.catalogName === resolvedCatalog && preview.data?.databaseName === resolvedDatabase && preview.data?.objectName === resolvedObject ? preview.data : undefined;
  const previewRows = currentPreview?.data ?? [];
  const previewColumns = currentPreview?.columns?.map((column) => column.name ?? '-') ?? [];
  const previewQueried = Boolean(currentPreview);
  const queryResult = executeQuery.data;
  const queryRows = queryResult?.data ?? [];
  const queryColumns = queryResult?.columns?.map((column) => column.name ?? '-') ?? [];
  const refreshHistoryResult = refreshHistoryLoadedKey === refreshHistoryKey ? refreshHistoryQuery.data : undefined;
  const refreshHistoryRows = refreshHistoryResult?.data ?? [];
  const refreshHistoryColumns = refreshHistoryResult?.columns?.map((column) => column.name ?? '-') ?? [];
  const partitionRows = partitions.data?.data ?? [];
  const sortedPartitionRows = sortStarRocksPartitionRows(partitionRows as Array<Record<string, unknown>>);
  const partitionColumns = partitions.data?.columns?.map((column) => column.name ?? '-') ?? [];

  function refreshBrowser() {
    setRefreshVersion((version) => version + 1);
    void catalogs.refetch();
    void databases.refetch();
    if (resolvedDatabase) void objects.refetch();
    if (resolvedDatabase && resolvedObject && activeDetail === 'definition') void definition.refetch();
    if (resolvedDatabase && resolvedObject && activeDetail === 'schema') void schema.refetch();
    if (resolvedDatabase && resolvedObject && activeDetail === 'partitions') void partitions.refetch();
    if (resolvedDatabase && resolvedObject && activeDetail === 'preview') void preview.refetch();
    if (resolvedDatabase && resolvedObject && activeDetail === 'refreshHistory') void loadRefreshHistory(true);
  }

  function startTreeResize(event: ReactMouseEvent<HTMLDivElement>) {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = treeWidth;
    const handleMouseMove = (moveEvent: MouseEvent) => {
      const nextWidth = Math.min(560, Math.max(280, startWidth + moveEvent.clientX - startX));
      setTreeWidth(nextWidth);
    };
    const handleMouseUp = () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  }

  async function handleExecuteQuery() {
    if (!connectionId || !querySql.trim()) return;
    try {
      await executeQuery.mutateAsync({ id: connectionId, data: { sql: querySql, limit: 1000 } });
      if (!/^\s*(select|with|show|desc|describe|explain)\b/i.test(querySql)) {
        refreshBrowser();
      }
    } catch (error) {
      toast.error(getErrorMessage(error, 'StarRocks SQL 命令执行失败'));
    }
  }

  async function executeObjectCommand(sql: string, successMessage: string) {
    if (!connectionId) return;
    try {
      await executeQuery.mutateAsync({ id: connectionId, data: { sql, limit: 1000 } });
      toast.success(successMessage);
      refreshBrowser();
    } catch (error) {
      toast.error(getErrorMessage(error, 'StarRocks 对象操作失败'));
    }
  }

  async function loadRefreshHistory(force = false) {
    if (!connectionId || !resolvedCatalog || !resolvedDatabase || !resolvedObject || !isMaterializedView) return;
    await loadRefreshHistoryFor(resolvedCatalog, resolvedDatabase, resolvedObject, force);
  }

  async function loadRefreshHistoryFor(catalogName: string, databaseName: string, objectName: string, force = false) {
    if (!connectionId || !catalogName || !databaseName || !objectName) return;
    const targetKey = `${connectionId}:${catalogName}.${databaseName}.${objectName}`;
    if (!force && refreshHistoryLoadedKey === targetKey) return;
    try {
      const taskNameResult = await refreshTaskNameQuery.mutateAsync({
        id: connectionId,
        data: {
          limit: 20,
          sql: buildStarRocksRefreshTaskNameSql(databaseName, objectName),
        },
      });
      const taskNames = extractStarRocksTaskNames(taskNameResult.data as Array<Record<string, unknown>>);
      if (!taskNames.length) {
        setRefreshHistoryLoadedKey(targetKey);
        toast.info('当前物化视图暂无可匹配的刷新任务');
        return;
      }
      await refreshHistoryQuery.mutateAsync({
        id: connectionId,
        data: {
          limit: 20,
          sql: buildStarRocksRefreshHistorySql(taskNames),
        },
      });
      setRefreshHistoryLoadedKey(targetKey);
    } catch (error) {
      toast.error(getErrorMessage(error, 'StarRocks 刷新历史读取失败'));
    }
  }

  function switchDetailTab(tab: StarRocksDetailTab) {
    setActiveDetail(tab);
    if (tab === 'refreshHistory') {
      void loadRefreshHistory(false);
    }
  }

  const deployedJobCount = deploymentRows.filter((job) => activeStarRocksDeploymentsForConnection(job, connection?.id).length > 0).length;
  const rightPanelContext = mode === 'browser'
    ? (resolvedCatalog && resolvedDatabase && resolvedObject ? `${resolvedCatalog}.${resolvedDatabase}.${resolvedObject}` : '请选择左侧对象')
    : mode === 'sql'
      ? (resolvedCatalog && resolvedDatabase ? `${resolvedCatalog}.${resolvedDatabase}` : '请选择左侧库或对象')
      : `当前连接：${connection.connectionName ?? connection.feAddress ?? '-'}`;

  return (
    <div className="flex min-h-0 h-full w-full flex-1 flex-col gap-0 bg-slate-50/60 xl:flex-row">
        <div
          className="relative grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)] border-r border-border-subtle bg-white xl:shrink-0"
          style={{ width: `min(100%, ${treeWidth}px)` }}
        >
          <Tooltip content="拖动调整目录宽度" side="right" className="absolute -right-1 top-0 z-20 hidden h-full w-2 xl:block">
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="拖动调整目录宽度"
              onMouseDown={startTreeResize}
              className="h-full w-full cursor-col-resize bg-zinc-100 transition hover:bg-primary/20"
            />
          </Tooltip>
          <div className="flex h-10 items-center justify-between gap-2 border-b border-border-subtle px-3">
            <div className="flex min-w-0 items-center gap-2">
              <Layers3 className="h-4 w-4 shrink-0 text-primary" />
              <span className="truncate text-sm font-bold text-slate-900">Catalog 目录</span>
              <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-400">{catalogRows.length}</span>
            </div>
            <Tooltip
              content="绕过 3 小时缓存，重新读取 Database、对象列表和当前详情"
              side="right"
              tooltipClassName="whitespace-normal w-60 text-left leading-4"
            >
              <Button size="sm" variant="ghost" className="h-7 w-7 rounded-md px-0" onClick={refreshBrowser} disabled={loadingTree || detailLoading}>
                <RefreshCw className={`h-3.5 w-3.5 ${loadingTree || detailLoading ? 'animate-spin' : ''}`} />
              </Button>
            </Tooltip>
          </div>
          <div className="min-h-0 overflow-auto p-3">
            {catalogs.isLoading ? (
              <div className="px-2 py-8 text-center text-xs font-semibold text-slate-400">正在加载 Catalog...</div>
            ) : catalogRows.length ? (
              <div className="space-y-2">
                {catalogRows.map((catalog) => {
                  const catalogName = catalog.catalogName ?? '';
                  const activeCatalog = resolvedCatalog === catalogName;
                  return (
                    <div key={catalogName} className={cn('rounded-lg border bg-white transition', activeCatalog ? 'border-primary/30 shadow-sm' : 'border-slate-200')}>
                      <button
                        type="button"
                        onClick={() => {
                          setAutoOpenDone(true);
                          if (activeCatalog) {
                            setSelectedCatalog(null);
                            setSelectedDatabase(null);
                          } else {
                            setSelectedCatalog(catalogName);
                            setSelectedDatabase(null);
                          }
                          setSelectedObject('');
                          setRefreshHistoryLoadedKey('');
                        }}
                        className={cn(
                          'flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left text-xs font-bold transition',
                          activeCatalog ? 'bg-primary/5 text-primary' : 'text-slate-700 hover:bg-slate-50 hover:text-primary',
                        )}
                      >
                        {activeCatalog ? <ChevronDown className="h-3.5 w-3.5 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0" />}
                        <Layers3 className="h-3.5 w-3.5 shrink-0" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate" title={catalogName}>{catalogName}</span>
                            <span className="mt-0.5 block truncate text-[11px] font-semibold text-slate-400">{catalog.catalogType || 'Catalog'}</span>
                          </span>
                        {activeCatalog ? <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-slate-400">{databaseRows.length} DB</span> : null}
                      </button>

                      {activeCatalog ? (
                        <div className="border-t border-slate-100 bg-slate-50/50 p-1.5">
                          {databases.isLoading ? (
                            <div className="px-7 py-4 text-xs font-semibold text-slate-400">正在加载 Database...</div>
                          ) : databaseRows.length ? (
                            <div className="space-y-1">
                              {databaseRows.map((database) => {
                                const databaseName = database.databaseName ?? '';
                                const activeDatabase = resolvedDatabase === databaseName;
                                return (
                                  <div key={`${catalogName}.${databaseName}`} className={cn('rounded-md border bg-white transition', activeDatabase ? 'border-primary/20' : 'border-transparent')}>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setAutoOpenDone(true);
                                        setSelectedDatabase(resolvedDatabase === databaseName ? '' : databaseName);
                                        setSelectedObject('');
                                      }}
                                      className={cn(
                                        'flex h-9 w-full items-center gap-2 px-2 text-left text-xs font-bold transition',
                                        activeDatabase ? 'bg-primary/5 text-primary' : 'text-slate-700 hover:bg-slate-50 hover:text-primary',
                                      )}
                                    >
                                      {activeDatabase ? <ChevronDown className="h-3.5 w-3.5 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0" />}
                                      <Database className="h-3.5 w-3.5 shrink-0" />
                                      <span className="min-w-0 flex-1 truncate" title={databaseName}>{databaseName}</span>
                                      {activeDatabase ? <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-400">{objectRows.length} 对象</span> : null}
                                    </button>

                                    {activeDatabase ? (
                                      <div className="border-t border-slate-100 p-1.5 pl-7">
                                        {objects.isFetching ? (
                                          <div className="px-2 py-3 text-xs font-semibold text-slate-400">加载对象...</div>
                                        ) : objectRows.length ? (
                                          objectRows.map((object) => {
                                            const objectName = object.objectName ?? '';
                                            const activeObject = resolvedObject === objectName;
                                            return (
                                              <button
                                                key={`${catalogName}.${databaseName}.${objectName}`}
                                                type="button"
                                                onClick={() => {
                                                  setSelectedObject(objectName);
                                                  if (activeDetail === 'refreshHistory' && object.objectType !== 'MATERIALIZED_VIEW') {
                                                    setActiveDetail('definition');
                                                  } else if (activeDetail === 'refreshHistory' && object.objectType === 'MATERIALIZED_VIEW') {
                                                    setTimeout(() => {
                                                      void loadRefreshHistoryFor(resolvedCatalog, databaseName, objectName, true);
                                                    }, 0);
                                                  }
                                                }}
                                                className={`flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-xs font-semibold transition ${
                                                  activeObject ? 'bg-primary/10 text-primary' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                                                }`}
                                              >
                                                <Table2 className="h-3.5 w-3.5 shrink-0" />
                                                <span className="min-w-0 flex-1 truncate" title={objectName}>{objectName}</span>
                                                <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-400">{objectTypeLabel(object.objectType)}</span>
                                              </button>
                                            );
                                          })
                                        ) : (
                                          <div className="px-2 py-3 text-xs font-semibold text-slate-400">暂无对象</div>
                                        )}
                                      </div>
                                    ) : null}
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="px-7 py-4 text-xs font-semibold text-slate-400">当前 Catalog 暂无 Database</div>
                          )}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="px-2 py-8 text-center text-xs font-semibold text-slate-400">暂无可见 Catalog</div>
            )}
          </div>
        </div>

        <div className="grid min-h-0 min-w-0 flex-1 grid-rows-[auto_minmax(0,1fr)] bg-white">
          <div className="flex h-10 items-center justify-between gap-3 border-b border-border-subtle px-4">
            <div className="min-w-0 truncate text-xs font-bold text-slate-500">{rightPanelContext}</div>
            <div className="flex shrink-0 items-center gap-1 rounded-lg bg-slate-100 p-0.5">
              <StarRocksCompactTabButton
                active={mode === 'browser'}
                icon={<DatabaseZap className="h-3.5 w-3.5" />}
                label="元数据"
                onClick={() => onModeChange('browser')}
              />
              <StarRocksCompactTabButton
                active={mode === 'sql'}
                icon={<Play className="h-3.5 w-3.5" />}
                label="SQL 命令"
                onClick={() => onModeChange('sql')}
              />
              <StarRocksCompactTabButton
                active={mode === 'jobs'}
                icon={<Rocket className="h-3.5 w-3.5" />}
                label={`部署作业 ${deployedJobCount}/${deploymentRows.length}`}
                onClick={() => onModeChange('jobs')}
              />
            </div>
          </div>

          {mode === 'sql' ? (
            <div className="min-h-0 overflow-auto bg-white p-5">
              <StarRocksSqlCommandPanel
                columns={queryColumns}
                disabled={executeQuery.isPending}
                onChangeSql={setQuerySql}
                onSubmit={handleExecuteQuery}
                quickCommands={buildStarRocksQuickCommands(resolvedCatalog, resolvedDatabase, resolvedObject)}
                queried={Boolean(queryResult)}
                rows={queryRows as Array<Record<string, unknown>>}
                sql={querySql}
              />
            </div>
          ) : mode === 'jobs' ? (
            <div className="min-h-0 overflow-auto bg-white">
              <StarRocksDeploymentJobsPanel
                connections={connection ? [connection] : []}
                jobsFetching={deploymentJobsFetching}
                jobsLoading={deploymentJobsLoading}
                onJobsRefetch={onDeploymentJobsRefetch}
                rows={deploymentRows}
                selectedConnection={connection}
              />
            </div>
          ) : (
            <div className="grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)] bg-white">
              <div className="flex h-9 items-center justify-start border-b border-border-subtle px-3">
                <div className="flex shrink-0 items-center gap-1 rounded-lg bg-slate-100 p-0.5">
                  {[
                    { key: 'definition', label: '定义', icon: FileText },
                    { key: 'schema', label: 'Schema', icon: Columns3 },
                    { key: 'partitions', label: '分区', icon: Table2 },
                    ...(isMaterializedView ? [{ key: 'refreshHistory', label: '刷新历史', icon: FileClock }] : []),
                    { key: 'preview', label: '预览', icon: Eye },
                    { key: 'operations', label: '操作', icon: Play },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => switchDetailTab(item.key as StarRocksDetailTab)}
                        className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-bold transition ${
                          activeDetail === item.key ? 'bg-white text-primary shadow-sm' : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="min-h-0 overflow-auto p-3">
            {detailError ? (
              <div className="rounded-lg border border-rose-100 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
                StarRocks 浏览失败：{getErrorMessage(detailError, '请检查连接、账号权限和默认库')}
              </div>
            ) : !resolvedDatabase || !resolvedObject ? (
              <div className="flex h-full min-h-[360px] items-center justify-center text-sm font-medium text-muted-foreground">请选择左侧对象。</div>
            ) : detailLoading ? (
              <div className="flex h-full min-h-[360px] items-center justify-center text-sm font-medium text-muted-foreground">正在加载 StarRocks 元数据...</div>
            ) : activeDetail === 'operations' ? (
              <StarRocksObjectOperationsPanel
                catalogName={resolvedCatalog}
                databaseName={resolvedDatabase}
                disabled={executeQuery.isPending}
                objectName={resolvedObject}
                objectType={selectedObjectInfo?.objectType}
                partitionsLoading={partitions.isFetching}
                partitionRows={sortedPartitionRows}
                onExecute={executeObjectCommand}
              />
            ) : activeDetail === 'definition' ? (
              <StarRocksDefinitionPanel definition={definition.data} />
            ) : activeDetail === 'schema' ? (
              <SimpleTable
                columns={['字段', '类型', '可空', '键', '默认值', '扩展']}
                rows={(schema.data?.columns ?? []).map((column) => [
                  column.name ?? '-',
                  column.type ?? '-',
                  column.nullable ?? '-',
                  column.key ?? '-',
                  column.defaultValue ?? '-',
                  column.extra ?? '-',
                ])}
                empty="暂无 Schema 信息"
              />
            ) : activeDetail === 'partitions' ? (
              sortedPartitionRows.length ? (
                <ObjectTable columns={partitionColumns} rows={sortedPartitionRows} />
              ) : (
                <div className="rounded-lg border border-dashed border-slate-200 px-4 py-10 text-center text-sm font-medium text-slate-400">
                  {partitions.data ? '当前对象暂无分区信息' : '正在等待分区信息'}
                </div>
              )
            ) : activeDetail === 'refreshHistory' ? (
              <StarRocksRefreshHistoryPanel
                columns={refreshHistoryColumns}
                disabled={refreshTaskNameQuery.isPending || refreshHistoryQuery.isPending}
                error={refreshTaskNameQuery.error || refreshHistoryQuery.error}
                loaded={Boolean(refreshHistoryResult)}
                onRefresh={() => loadRefreshHistory(true)}
                rows={refreshHistoryRows as Array<Record<string, unknown>>}
              />
            ) : activeDetail === 'preview' ? (
              <div className="grid min-h-[520px] w-full grid-rows-[auto_minmax(0,1fr)] gap-3">
                <div className="flex h-10 items-center justify-between gap-3 rounded-lg border border-border-subtle bg-slate-50 px-3">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-700">数据预览</div>
                    <div className="mt-0.5 text-[11px] font-medium text-slate-500">
                      {previewQueried ? `已返回 ${previewRows.length} 条，预览上限 ${STARROCKS_PREVIEW_LIMIT} 条` : `自动读取前 ${STARROCKS_PREVIEW_LIMIT} 条`}
                    </div>
                  </div>
                  <Button size="sm" className="h-7" variant="primary" disabled={preview.isFetching} onClick={() => void preview.refetch()}>
                    {preview.isFetching ? '查询中...' : '刷新预览'}
                  </Button>
                </div>
                {previewRows.length ? (
                  <ObjectTable columns={previewColumns} rows={previewRows as Array<Record<string, unknown>>} />
                ) : (
                  <div className="rounded-lg border border-dashed border-slate-200 px-4 py-10 text-center text-sm font-medium text-slate-400">
                    {previewQueried ? `查询完成，返回 0 条，预览上限 ${STARROCKS_PREVIEW_LIMIT} 条` : preview.isFetching ? `正在读取前 ${STARROCKS_PREVIEW_LIMIT} 条数据` : `选择对象后自动读取前 ${STARROCKS_PREVIEW_LIMIT} 条数据`}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
          )}
      </div>
    </div>
  );
}

type StarRocksDetailTab = 'definition' | 'schema' | 'partitions' | 'refreshHistory' | 'preview' | 'operations';

function StarRocksRefreshHistoryPanel({
  columns,
  disabled,
  error,
  loaded,
  onRefresh,
  rows,
}: {
  columns: string[];
  disabled: boolean;
  error: unknown;
  loaded: boolean;
  onRefresh: () => void;
  rows: Array<Record<string, unknown>>;
}) {
  const durations = rows
    .map((row) => ({
      durationMs: getRefreshDurationMs(row),
      state: stringifyPartitionValue(row.STATE ?? row.state),
      time: stringifyPartitionValue(row.CREATE_TIME ?? row.create_time),
    }))
    .filter((item) => item.durationMs > 0)
    .slice(0, 20)
    .reverse();
  const maxDuration = Math.max(...durations.map((item) => item.durationMs), 0);
  const latestDuration = durations.at(-1)?.durationMs ?? 0;
  const avgDuration = durations.length
    ? durations.reduce((total, item) => total + item.durationMs, 0) / durations.length
    : 0;
  const successCount = rows.filter((row) => stringifyPartitionValue(row.STATE ?? row.state).toUpperCase() === 'SUCCESS').length;
  const failedCount = rows.filter((row) => stringifyPartitionValue(row.STATE ?? row.state).toUpperCase() === 'FAILED').length;

  return (
    <div className="grid min-h-[520px] w-full grid-rows-[auto_auto_minmax(0,1fr)] gap-3">
      <div className="flex h-10 items-center justify-between gap-3 rounded-lg border border-border-subtle bg-slate-50 px-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="text-xs font-bold text-slate-800">物化视图刷新历史</span>
          <span className="truncate text-[11px] font-semibold text-slate-500">
            information_schema.task_runs · 最近 20 条
          </span>
        </div>
        <Button size="sm" className="h-7" variant="primary" disabled={disabled} onClick={onRefresh}>
          <RefreshCw className={`h-3.5 w-3.5 ${disabled ? 'animate-spin' : ''}`} />
          {disabled ? '读取中...' : loaded ? '重新读取' : '读取历史'}
        </Button>
      </div>
      {error ? (
        <div className="rounded-lg border border-rose-100 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
          刷新历史读取失败：{getErrorMessage(error, '请检查 StarRocks information_schema 权限')}
        </div>
      ) : null}
      <div className="grid gap-3 lg:grid-cols-[14rem_minmax(0,1fr)]">
        <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-1">
          <RefreshMetricCard label="最近耗时" value={formatDuration(latestDuration)} />
          <RefreshMetricCard label="平均耗时" value={formatDuration(avgDuration)} />
          <RefreshMetricCard label="成功 / 失败" value={`${successCount} / ${failedCount}`} />
        </div>
        <div className="rounded-lg border border-border-subtle bg-white p-3 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-black text-slate-800">耗时趋势</div>
              <div className="mt-0.5 text-xs font-semibold text-slate-500">最近 {durations.length} 次有起止时间的刷新记录。</div>
            </div>
            <span className="rounded-full bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-500">越高越慢</span>
          </div>
          {durations.length ? (
            <RefreshDurationChart durations={durations} maxDuration={maxDuration} />
          ) : (
            <div className="mt-4 flex h-32 items-center justify-center rounded-lg border border-dashed border-slate-200 px-4 text-center text-xs font-semibold text-slate-400">
              {rows.length ? '刷新记录缺少有效起止时间，无法计算耗时。' : '暂无刷新记录，无法展示耗时趋势。'}
            </div>
          )}
        </div>
      </div>
      {rows.length ? (
        <RefreshHistoryTable columns={columns} rows={rows} />
      ) : (
        <div className="rounded-lg border border-dashed border-slate-200 px-4 py-10 text-center text-sm font-medium text-slate-400">
          {disabled ? '正在读取刷新历史...' : loaded ? '暂无刷新历史' : '点击「读取历史」后再查询最近 20 条刷新记录'}
        </div>
      )}
    </div>
  );
}

function RefreshHistoryTable({ columns, rows }: { columns: string[]; rows: Array<Record<string, unknown>> }) {
  const [expandedCell, setExpandedCell] = useState('');
  const resolvedColumns = sortRefreshHistoryColumns(columns.length ? columns : Object.keys(rows[0] ?? {}));
  const longColumns = new Set(['ERROR_MESSAGE', 'EXTRA_MESSAGE', 'PROPERTIES']);
  const tableWidth = `${resolvedColumns.reduce((total, column) => total + getRefreshHistoryColumnWidth(column), 0)}rem`;

  return (
    <div className="w-full overflow-auto rounded-xl border border-border-subtle">
      <table className="table-fixed text-left text-xs" style={{ width: tableWidth }}>
        <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500">
          <tr>
            {resolvedColumns.map((column) => (
              <th
                key={column}
                className="px-3 py-2 font-bold"
                style={{ width: `${getRefreshHistoryColumnWidth(column)}rem` }}
              >
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border-subtle bg-white">
          {rows.map((row, index) => (
            <tr key={index} className="align-top">
              {resolvedColumns.map((column) => {
                const value = formatHistoryCell(row[column]);
                const isLong = longColumns.has(column);
                const isTime = column === 'CREATE_TIME' || column === 'FINISH_TIME';
                const cellKey = `${index}:${column}`;
                const expanded = expandedCell === cellKey;
                return (
                  <td key={column} className="px-3 py-2 font-medium text-slate-700">
                    {isLong ? (
                      <div className="group relative">
                        {expanded ? (
                          <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-md bg-slate-50 p-2 font-mono text-[11px] leading-4 text-slate-700">
                            {value}
                          </pre>
                        ) : (
                          <div className="truncate rounded-md bg-slate-50 px-2 py-1.5 font-mono text-[11px] leading-4 text-slate-600" title={value}>
                            {value}
                          </div>
                        )}
                        {value !== '-' ? (
                          <div className="mt-1 flex items-center gap-2">
                            <button
                              type="button"
                              className="text-[11px] font-bold text-primary opacity-80 hover:opacity-100"
                              onClick={() => setExpandedCell(expanded ? '' : cellKey)}
                            >
                              {expanded ? '收起' : '展开'}
                            </button>
                            <button
                              type="button"
                              className="text-[11px] font-bold text-slate-500 opacity-80 hover:opacity-100"
                              onClick={() => void navigator.clipboard.writeText(value)}
                            >
                              复制
                            </button>
                          </div>
                        ) : null}
                      </div>
                    ) : (
                      <div className={isTime ? 'whitespace-nowrap' : 'truncate'} title={value}>{formatHistoryDisplayValue(column, value)}</div>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function sortRefreshHistoryColumns(columns: string[]) {
  const priority = [
    'QUERY_ID',
    'TASK_NAME',
    'CREATE_TIME',
    'FINISH_TIME',
    'STATE',
    'PROGRESS',
    'EXTRA_MESSAGE',
    'PROPERTIES',
    'ERROR_CODE',
    'ERROR_MESSAGE',
  ];
  const priorityIndex = new Map(priority.map((column, index) => [column, index]));
  return [...columns].sort((left, right) => {
    const leftIndex = priorityIndex.get(left) ?? Number.MAX_SAFE_INTEGER;
    const rightIndex = priorityIndex.get(right) ?? Number.MAX_SAFE_INTEGER;
    if (leftIndex !== rightIndex) return leftIndex - rightIndex;
    return left.localeCompare(right);
  });
}

function getRefreshHistoryColumnWidth(column: string) {
  if (column === 'STATE') return 7;
  if (column === 'PROGRESS') return 7;
  if (column === 'ERROR_CODE') return 8;
  if (column === 'CREATE_TIME' || column === 'FINISH_TIME') return 18;
  if (column === 'QUERY_ID') return 20;
  if (column === 'TASK_NAME') return 10;
  if (column === 'ERROR_MESSAGE') return 22;
  if (column === 'EXTRA_MESSAGE') return 24;
  if (column === 'PROPERTIES') return 18;
  return 10;
}

function formatHistoryDisplayValue(column: string, value: string) {
  if (column === 'CREATE_TIME' || column === 'FINISH_TIME') {
    return formatHistoryTime(value);
  }
  return value;
}

function formatHistoryTime(value: string) {
  if (!value || value === '-') return value;
  const timestamp = parseTimeValue(value);
  if (!timestamp) return value;
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local';
  return `${new Date(timestamp).toLocaleString('zh-CN', {
    hour12: false,
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    year: 'numeric',
  })} ${timezone}`;
}

function formatHistoryCell(value: unknown) {
  const text = stringifyPartitionValue(value);
  if (!text) return '-';
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

function RefreshDurationChart({
  durations,
  maxDuration,
}: {
  durations: Array<{ durationMs: number; state: string; time: string }>;
  maxDuration: number;
}) {
  const width = 720;
  const height = 160;
  const chartTop = 16;
  const chartBottom = 34;
  const chartHeight = height - chartTop - chartBottom;
  const barGap = 6;
  const barWidth = Math.max((width - barGap * (durations.length + 1)) / durations.length, 8);

  return (
    <div className="mt-4 overflow-x-auto rounded-lg border border-slate-100 bg-slate-50/70 p-3">
      <svg
        className="block min-w-[720px]"
        height={height}
        role="img"
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
      >
        <title>物化视图刷新耗时趋势</title>
        <line x1="0" x2={width} y1={height - chartBottom} y2={height - chartBottom} stroke="#cbd5e1" strokeWidth="1" />
        {durations.map((item, index) => {
          const x = barGap + index * (barWidth + barGap);
          const barHeight = maxDuration > 0 ? Math.max((item.durationMs / maxDuration) * chartHeight, 6) : 6;
          const y = height - chartBottom - barHeight;
          const failed = item.state.toUpperCase() === 'FAILED';
          return (
            <g key={`${item.time}-${index}`}>
              <title>{`${item.time || '未知时间'} / ${formatDuration(item.durationMs)} / ${item.state || '-'}`}</title>
              <rect
                fill={failed ? '#fb7185' : '#0ea5e9'}
                height={barHeight}
                rx="5"
                width={barWidth}
                x={x}
                y={y}
              />
              <text
                fill="#64748b"
                fontSize="10"
                fontWeight="700"
                textAnchor="middle"
                x={x + barWidth / 2}
                y={height - 12}
              >
                {formatDuration(item.durationMs)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function RefreshMetricCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border-subtle bg-white px-3 py-2 shadow-sm">
      <div className="text-[10px] font-black uppercase tracking-widest text-slate-400">{label}</div>
      <div className="mt-1 text-sm font-black text-slate-950">{value}</div>
    </div>
  );
}

function getRefreshDurationMs(row: Record<string, unknown>) {
  const start = parseTimeValue(row.CREATE_TIME ?? row.create_time);
  const end = parseTimeValue(row.FINISH_TIME ?? row.finish_time);
  if (!start || !end || end < start) return 0;
  return end - start;
}

function parseTimeValue(value: unknown) {
  const text = stringifyPartitionValue(value);
  if (!text) return 0;
  const dateTimeMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?/);
  if (dateTimeMatch) {
    const [, year, month, day, hour, minute, second, fraction = '0'] = dateTimeMatch;
    const millisecond = Number(fraction.padEnd(3, '0').slice(0, 3));
    return new Date(
      Number(year),
      Number(month) - 1,
      Number(day),
      Number(hour),
      Number(minute),
      Number(second),
      millisecond,
    ).getTime();
  }
  const time = new Date(text).getTime();
  return Number.isNaN(time) ? 0 : time;
}

function formatDuration(durationMs: number) {
  if (!durationMs || durationMs < 0) return '-';
  if (durationMs < 1000) return `${Math.round(durationMs)}ms`;
  const seconds = durationMs / 1000;
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)}s`;
  const minutes = Math.floor(seconds / 60);
  const remainSeconds = Math.round(seconds % 60);
  return `${minutes}m ${remainSeconds}s`;
}

function StarRocksDefinitionPanel({ definition }: { definition?: StarRocksObjectDefinitionResponse }) {
  if (!definition) {
    return <div className="rounded-lg border border-dashed border-slate-200 px-4 py-10 text-center text-sm font-medium text-slate-400">暂无对象定义信息</div>;
  }
  const createSql = definition.createSql ?? '';
  const objectComment = extractStarRocksObjectComment(createSql);

  async function copySql() {
    try {
      await navigator.clipboard.writeText(createSql);
      toast.success('定义 SQL 已复制');
    } catch {
      toast.error('复制失败，请手动复制');
    }
  }

  return (
    <div className="space-y-3">
      <div className="grid min-w-0 grid-cols-[7rem_minmax(14rem,1.2fr)_7rem_minmax(12rem,1fr)] overflow-hidden rounded-lg border border-border-subtle bg-white text-xs shadow-sm">
        <StarRocksDefinitionInlineItem label="Database" value={definition.databaseName ?? '-'} />
        <StarRocksDefinitionInlineItem label="对象名" value={definition.objectName ?? '-'} />
        <StarRocksDefinitionInlineItem label="类型" value={objectTypeLabel(definition.objectType)} />
        <StarRocksDefinitionInlineItem label="COMMENT" value={objectComment || '-'} last />
      </div>
      <div className="rounded-lg border border-border-subtle bg-slate-950 shadow-sm">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5">
          <div className="text-xs font-bold uppercase tracking-widest text-slate-400">CREATE SQL</div>
          <Button size="sm" variant="ghost" className="h-7 text-slate-200 hover:bg-white/10 hover:text-white" onClick={copySql}>
            复制 SQL
          </Button>
        </div>
        <pre className="max-h-[520px] overflow-auto p-4 text-xs leading-5 text-slate-100">
          <code>{createSql || '-- 暂无 DDL'}</code>
        </pre>
      </div>
    </div>
  );
}

function StarRocksDefinitionInlineItem({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return (
    <div className={cn('flex min-w-0 items-center gap-2 border-r border-border-subtle px-3 py-2', last && 'border-r-0')}>
      <span className="shrink-0 text-[10px] font-bold uppercase tracking-wide text-slate-400">{label}</span>
      <span className="min-w-0 truncate font-semibold text-slate-800" title={value}>{value}</span>
    </div>
  );
}

function StarRocksFormModal({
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
  form: StarRocksConnectionRequest;
  onFormChange: (form: StarRocksConnectionRequest) => void;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  open: boolean;
  submitLabel: string;
  title: string;
}) {
  const queryPort = Number(form.queryPort);
  const canSubmit = Boolean(
    form.connectionName.trim() &&
    form.feAddress.trim() &&
    form.username.trim() &&
    Number.isFinite(queryPort) &&
    queryPort > 0,
  );

  return (
    <Modal disabled={disabled} submitDisabled={disabled || !canSubmit} onOpenChange={onOpenChange} open={open} submitLabel={submitLabel} title={title} onSubmit={onSubmit}>
      <div className="grid gap-4 md:grid-cols-2">
        <Field
          label="连接名称"
          value={form.connectionName}
          onChange={(event) => onFormChange({ ...form, connectionName: event.target.value })}
          placeholder="starrocks"
          required
          error={open && !form.connectionName.trim() ? '请输入连接名称' : undefined}
        />
        <Field
          label="FE 地址"
          value={form.feAddress}
          onChange={(event) => onFormChange({ ...form, feAddress: event.target.value })}
          placeholder="192.168.103.201"
          required
          error={open && !form.feAddress.trim() ? '请输入 FE 地址' : undefined}
        />
        <Field
          label="查询端口"
          type="number"
          value={form.queryPort}
          onChange={(event) => onFormChange({ ...form, queryPort: Number(event.target.value) })}
          placeholder="9030"
          min={1}
          required
          error={open && (!Number.isFinite(queryPort) || queryPort <= 0) ? '请输入有效端口' : undefined}
        />
        <Field
          label="默认库"
          value={form.defaultDatabase}
          onChange={(event) => onFormChange({ ...form, defaultDatabase: event.target.value })}
          placeholder="scm"
        />
        <Field
          label="用户名"
          value={form.username}
          onChange={(event) => onFormChange({ ...form, username: event.target.value })}
          placeholder="root"
          required
          error={open && !form.username.trim() ? '请输入用户名' : undefined}
        />
        <Field
          label="密码"
          type="password"
          value={form.password ?? ''}
          onChange={(event) => onFormChange({ ...form, password: event.target.value })}
          placeholder="留空则编辑时保留原密码"
        />
        <div className="md:col-span-2">
          <Field
            label="描述"
            value={form.description ?? ''}
            onChange={(event) => onFormChange({ ...form, description: event.target.value })}
            placeholder="用于数据资源浏览和预览查询"
          />
        </div>
      </div>
    </Modal>
  );
}
