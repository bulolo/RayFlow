'use client';

import { useMemo, useState } from 'react';
import { DatabaseZap, Search } from 'lucide-react';
import {
  type StarRocksConnectionRequest,
  type StarRocksConnectionResponse,
  useCheckStarRocksConnection,
  useCreateStarRocksConnection,
  useDeleteStarRocksConnection,
  useListStarRocksConnections,
  useUpdateStarRocksConnection,
} from '@/shared/api/generated';
import { Button, ConfirmModal, Field, Modal } from '@/components/ui';
import { ConnectionStatusBadge } from '@/features/resource-center/components/connection-status-badge';
import { ResourcePanelSkeleton } from '@/features/resource-center/components/resource-panel-skeleton';
import {
  connectionStatusLabel,
  emptyStarRocksForm,
  normalizeStarRocksForm,
} from '@/features/resource-center/lib/resource-center-forms';
import { getErrorMessage } from '@/lib/error-message';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';

export function StarRocksConnectionsPanel() {
  const starrocks = useListStarRocksConnections(undefined, { query: { refetchOnMount: 'always' } });
  const createConnection = useCreateStarRocksConnection();
  const updateConnection = useUpdateStarRocksConnection();
  const deleteConnection = useDeleteStarRocksConnection();
  const checkConnection = useCheckStarRocksConnection();
  const rows = useMemo(() => starrocks.data?.list ?? [], [starrocks.data?.list]);
  const [keyword, setKeyword] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingConnection, setEditingConnection] = useState<StarRocksConnectionResponse | null>(null);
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
  const selectedConnection = filteredRows.find((row) => row.id === selectedId) ?? filteredRows[0];
  const saving = createConnection.isPending || updateConnection.isPending || deleteConnection.isPending || checkConnection.isPending;
  const initialLoading = !starrocks.data && (starrocks.isLoading || starrocks.isFetching);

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
      defaultDatabase: connection.defaultDatabase ?? 'default',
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

  async function handleCheck() {
    if (!selectedConnection?.id) return;
    try {
      const ok = await checkConnection.mutateAsync({ id: selectedConnection.id });
      await starrocks.refetch();
      if (ok) {
        toast.success(`StarRocks 连接「${selectedConnection.connectionName}」连通正常`);
        return;
      }
      toast.error(`StarRocks 连接「${selectedConnection.connectionName}」连通失败`);
    } catch (error) {
      await starrocks.refetch();
      toast.error(getErrorMessage(error, '检测 StarRocks 连接失败'));
    }
  }

  return (
    initialLoading ? <ResourcePanelSkeleton /> :
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="min-w-0 border border-border-subtle bg-white">
        <div className="flex flex-col gap-3 border-b border-border-subtle px-5 py-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-2">
            <DatabaseZap className="h-4 w-4 text-primary" />
            <h3 className="text-base font-bold text-foreground">StarRocks</h3>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" disabled={!selectedConnection || saving} onClick={handleCheck}>测试连接</Button>
            <Button size="sm" variant="primary" onClick={openCreate}>添加 StarRocks 连接</Button>
          </div>
        </div>
        <div className="grid gap-3 border-b border-border-subtle p-5 md:grid-cols-3">
          {[
            ['连接', String(rows.length)],
            ['启用', String(rows.filter((row) => row.status === 'ACTIVE').length)],
            ['默认端口', '9030'],
          ].map(([label, value]) => (
            <div key={label} className="bg-slate-50 px-4 py-3">
              <div className="text-[11px] font-bold text-muted-foreground">{label}</div>
              <div className="mt-1 text-xl font-bold text-slate-900">{value}</div>
            </div>
          ))}
        </div>
        <div className="border-b border-border-subtle p-4">
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="搜索 StarRocks 连接"
              className="h-9 w-full rounded-lg border border-border-subtle bg-white pl-9 pr-3 text-sm font-medium outline-none transition focus:border-primary/40 focus:ring-2 focus:ring-primary/10"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <div className="min-w-[760px]">
            <div className="grid grid-cols-5 bg-slate-50 px-4 py-2.5 text-xs font-bold text-muted-foreground">
              <span>名称</span>
              <span>FE 地址</span>
              <span>端口</span>
              <span>默认库</span>
              <span className="text-right">状态</span>
            </div>
            {filteredRows.length > 0 ? (
              filteredRows.map((row) => {
                const selected = selectedConnection?.id === row.id;
                return (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => setSelectedId(row.id ?? null)}
                    className={cn(
                      'grid w-full grid-cols-5 border-t border-border-subtle px-4 py-3 text-left text-sm transition-colors',
                      selected ? 'bg-primary/5' : 'hover:bg-slate-50',
                    )}
                  >
                    <span className="min-w-0 truncate font-bold text-slate-900">{row.connectionName}</span>
                    <span className="min-w-0 truncate text-slate-600">{row.feAddress}</span>
                    <span className="min-w-0 truncate text-slate-600">{row.queryPort}</span>
                    <span className="min-w-0 truncate text-slate-600">{row.defaultDatabase}</span>
                    <span className="text-right"><ConnectionStatusBadge status={connectionStatusLabel(row.status)} /></span>
                  </button>
                );
              })
            ) : (
              <div className="border-t border-border-subtle px-4 py-10 text-center text-sm font-medium text-muted-foreground">
                {rows.length === 0 ? '暂无 StarRocks 连接，请添加真实连接。' : '没有匹配的连接'}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="border border-border-subtle bg-white p-5">
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-4">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">当前选择</div>
            <div className="mt-1 text-base font-bold text-foreground">{selectedConnection?.connectionName ?? '-'}</div>
          </div>
          {selectedConnection ? <ConnectionStatusBadge status={connectionStatusLabel(selectedConnection.status)} /> : null}
        </div>
        <div className="mt-4 space-y-3">
          {[
            ['FE 地址', selectedConnection?.feAddress ?? '-'],
            ['查询端口', String(selectedConnection?.queryPort ?? '-')],
            ['用户名', selectedConnection?.username ?? '-'],
            ['默认库', selectedConnection?.defaultDatabase ?? '-'],
            ['连接类型', 'StarRocks FE'],
          ].map(([label, value]) => (
            <div key={label} className="flex items-start justify-between gap-4 text-sm">
              <span className="shrink-0 text-muted-foreground">{label}</span>
              <span className="min-w-0 break-words text-right font-semibold text-slate-700">{value}</span>
            </div>
          ))}
        </div>
        <div className="mt-5 grid grid-cols-2 gap-2">
          <Button size="sm" disabled={!selectedConnection} onClick={() => selectedConnection && openEdit(selectedConnection)}>编辑</Button>
          <Button size="sm" variant="ghost" disabled={!selectedConnection} onClick={() => selectedConnection && setPendingDeleteConnection(selectedConnection)}>删除</Button>
        </div>
      </div>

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
  return (
    <Modal disabled={disabled} onOpenChange={onOpenChange} open={open} submitLabel={submitLabel} title={title} onSubmit={onSubmit}>
      <div className="grid gap-4 md:grid-cols-2">
        <Field
          label="连接名称"
          value={form.connectionName}
          onChange={(event) => onFormChange({ ...form, connectionName: event.target.value })}
          placeholder="starrocks"
        />
        <Field
          label="FE 地址"
          value={form.feAddress}
          onChange={(event) => onFormChange({ ...form, feAddress: event.target.value })}
          placeholder="192.168.103.201"
        />
        <Field
          label="查询端口"
          type="number"
          value={form.queryPort}
          onChange={(event) => onFormChange({ ...form, queryPort: Number(event.target.value) })}
          placeholder="9030"
        />
        <Field
          label="默认库"
          value={form.defaultDatabase}
          onChange={(event) => onFormChange({ ...form, defaultDatabase: event.target.value })}
          placeholder="default"
        />
        <Field
          label="用户名"
          value={form.username}
          onChange={(event) => onFormChange({ ...form, username: event.target.value })}
          placeholder="root"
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
