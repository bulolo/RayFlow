'use client';

import { ResourceNameCell } from '@/features/resource-center/components/resource-name-cell';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Activity, DatabaseZap, Eye, Pencil, Search, Trash2 } from 'lucide-react';
import {
  type StarRocksConnectionRequest,
  type StarRocksConnectionResponse,
  useCheckStarRocksConnection,
  useCreateStarRocksConnection,
  useDeleteStarRocksConnection,
  useUpdateStarRocksConnection,
} from '@/shared/api';
import { Button, ConfirmModal, Field, Modal } from '@/components/ui';
import { TablePagination } from '@/components/data-display/table-shell';
import { ConnectionStatusBadge } from '@/features/resource-center/components/connection-status-badge';
import { ResourceActionButton } from '@/features/resource-center/components/resource-action-button';
import { ResourcePanelSkeleton } from '@/features/resource-center/components/resource-panel-skeleton';
import { useAutoCheckUntestedConnections } from '@/features/resource-center/hooks/use-auto-check-untested-connections';
import {
  connectionStatusLabel,
  emptyStarRocksForm,
  normalizeStarRocksForm,
} from '@/features/resource-center/lib/resource-center-forms';
import { useWorkspaceStarRocksConnections } from '@/shared/api/use-workspace-connections';
import { getErrorMessage } from '@/lib/error-message';
import { cn } from '@/lib/utils';
import { toast } from '@/lib/toast';
import { StarRocksBrowserSection } from '@/features/resource-center/components/starrocks-connections-content';

import { StarRocksDeploymentJobsPanel } from '@/features/resource-center/components/starrocks-deployment-jobs-content';

export function StarRocksConnectionsPanel() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState<'connections' | 'jobs'>('connections');
  const starrocks = useWorkspaceStarRocksConnections();
  const createConnection = useCreateStarRocksConnection();
  const updateConnection = useUpdateStarRocksConnection();
  const deleteConnection = useDeleteStarRocksConnection();
  const checkConnection = useCheckStarRocksConnection();
  const rows = useMemo(() => starrocks.data ?? [], [starrocks.data]);
  const requestedConnectionId = searchParams.get('connectionId');
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [detailTab, setDetailTab] = useState<'browser' | 'sql'>('browser');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingConnection, setEditingConnection] = useState<StarRocksConnectionResponse | null>(null);
  const [detailConnection, setDetailConnection] = useState<StarRocksConnectionResponse | null>(null);
  const [pendingDeleteConnection, setPendingDeleteConnection] = useState<StarRocksConnectionResponse | null>(null);
  const [form, setForm] = useState<StarRocksConnectionRequest>(emptyStarRocksForm);

  useEffect(() => {
    if (!requestedConnectionId || !rows.length) return;
    const requested = rows.find((row) => String(row.id) === requestedConnectionId);
    if (!requested) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Open the URL-requested connection after its async list loads.
    setActiveTab('connections');
    setSelectedId(requested.id ?? null);
    setDetailConnection((current) => current?.id === requested.id ? current : requested);
    setDetailTab('browser');
  }, [requestedConnectionId, rows]);

  function updateConnectionUrl(connectionId: number | null) {
    const params = new URLSearchParams(searchParams.toString());
    if (connectionId === null) params.delete('connectionId');
    else params.set('connectionId', String(connectionId));
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  function openConnection(connection: StarRocksConnectionResponse) {
    setActiveTab('connections');
    setSelectedId(connection.id ?? null);
    setDetailConnection(connection);
    setDetailTab('browser');
    if (connection.id != null) updateConnectionUrl(connection.id);
  }
  const filteredRows = useMemo(() => {
    const normalizedKeyword = keyword.trim().toLowerCase();
    if (!normalizedKeyword) return rows;
    return rows.filter((row) =>
      [row.connectionName, row.description, row.feAddress, row.defaultDatabase, row.username, row.connectionStatus, row.status]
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
  const initialLoading = !starrocks.data && (starrocks.isLoading || starrocks.isFetching);
  const activeConnectionCount = rows.filter((row) => row.connectionStatus === 'ACTIVE').length;
  const unavailableConnectionCount = rows.filter((row) => row.connectionStatus === 'UNREACHABLE').length;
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
      description: connection.description ?? '',
      feAddress: connection.feAddress ?? '',
      password: '',
      queryPort: connection.queryPort ?? 9030,
      status: connection.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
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
      <div className="flex gap-2" aria-label="管理视图">
        <Button size="sm" variant={activeTab === 'connections' ? 'primary' : 'secondary'} aria-pressed={activeTab === 'connections'} onClick={() => setActiveTab('connections')}>连接</Button>
        <Button size="sm" variant={activeTab === 'jobs' ? 'primary' : 'secondary'} aria-pressed={activeTab === 'jobs'} onClick={() => setActiveTab('jobs')}>部署作业</Button>
      </div>
      {activeTab === 'connections' ? (
      <div className="overflow-hidden border border-border-subtle bg-white">
        <div className="flex flex-col gap-3 border-b border-border-subtle bg-gradient-to-br from-slate-50 to-white px-5 py-5 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <DatabaseZap className="h-5 w-5 text-primary" />
              <h3 className="text-lg font-bold text-foreground">StarRocks 管理</h3>
            </div>
            <p className="mt-1 max-w-3xl text-sm font-medium leading-6 text-muted-foreground">
              管理 StarRocks 连接；部署作业在独立列表中管理，可部署到多个实例。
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
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)_minmax(0,0.4fr)_minmax(0,0.65fr)_minmax(0,0.45fr)_minmax(0,0.45fr)_11rem] items-center gap-4 border-b border-border-subtle bg-slate-50/70 px-5 py-2 text-xs font-semibold text-slate-500">
                <span>名称</span>
                <span>FE 地址</span>
                <span>端口</span>
                <span>默认库</span>
                <span className="text-right">连接状态</span>
                <span className="text-right">启用状态</span>
                <span className="text-right">操作</span>
              </div>
              {paginatedRows.length > 0 ? (
                paginatedRows.map((row) => {
                  const selected = selectedConnection?.id === row.id;
                  return (
                    <div
                      key={row.id}
                      onClick={() => openConnection(row)}
                      className={cn(
                        'grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)_minmax(0,0.4fr)_minmax(0,0.65fr)_minmax(0,0.45fr)_minmax(0,0.45fr)_11rem] items-center gap-4 border-b border-border-subtle px-5 py-3 last:border-b-0 text-left text-sm transition-colors',
                        selected ? 'bg-primary/5' : 'hover:bg-slate-50',
                      )}
                    >
                      <ResourceNameCell name={row.connectionName} description={row.description} />
                      <span className="min-w-0 break-all text-slate-600">{row.feAddress}</span>
                      <span className="min-w-0 break-words text-slate-600">{row.queryPort}</span>
                      <span className="min-w-0 break-words text-slate-600">{row.defaultDatabase}</span>
                      <span className="text-right"><ConnectionStatusBadge status={connectionStatusLabel(row.connectionStatus)} /></span>
                      <span className="text-right"><ConnectionStatusBadge status={row.status === 'INACTIVE' ? '停用' : '启用'} /></span>
                      <span className="flex justify-end gap-2">
                        <ResourceActionButton
                          label="详情"
                          onClick={(event) => {
                            event.stopPropagation();
                            openConnection(row);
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
                <div className="px-5 py-12 text-center text-sm font-medium text-slate-400">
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

      ) : <StarRocksDeploymentJobsPanel connections={rows} />}

      <Modal
        bodyClassName="flex min-h-0 flex-col p-0"
        cancelLabel="关闭"
        headerClassName="items-center px-4 py-2.5 sm:px-4"
        overlayClassName="backdrop-blur-0"
        size="fullscreen"
        onOpenChange={(open) => {
          if (!open) {
            setDetailConnection(null);
            updateConnectionUrl(null);
          }
        }}
        open={Boolean(detailConnection)}
        showSubmit={false}
        title={detailConnection?.connectionName ?? 'StarRocks 连接详情'}
        titleExtra={<ConnectionStatusBadge status={connectionStatusLabel(detailConnection?.connectionStatus)} />}
      >
        <StarRocksBrowserSection
          key={detailConnection?.id ?? 'empty'}
          connection={detailConnection ?? undefined}
          mode={detailTab}
          onModeChange={setDetailTab}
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
          autoComplete="off"
          error={open && !form.username.trim() ? '请输入用户名' : undefined}
        />
        <Field
          label="密码"
          type="password"
          value={form.password ?? ''}
          onChange={(event) => onFormChange({ ...form, password: event.target.value })}
          autoComplete="new-password"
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
