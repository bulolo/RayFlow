'use client';

import { ResourceNameCell } from '@/features/resource-center/components/resource-name-cell';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Activity, Eye, Pencil, Search, Trash2, Waves } from 'lucide-react';
import {
  type PaimonCatalogResponse,
  getPaimonCatalog,
  useCheckPaimonCatalog,
  useCreatePaimonCatalog,
  useDeletePaimonCatalog,
  useListPaimonCatalogs,
  useUpdatePaimonCatalog,
} from '@/shared/api';
import { Badge, Button, ConfirmModal, Field, Modal, SelectField, Textarea } from '@/components/ui';
import { TablePagination } from '@/components/data-display/table-shell';
import { ConnectionStatusBadge } from '@/features/resource-center/components/connection-status-badge';
import { ResourceActionButton } from '@/features/resource-center/components/resource-action-button';
import { ResourcePanelSkeleton } from '@/features/resource-center/components/resource-panel-skeleton';
import { useAutoCheckUntestedConnections } from '@/features/resource-center/hooks/use-auto-check-untested-connections';
import {
  type PaimonCatalogFormState,
  connectionStatusLabel,
  emptyPaimonForm,
  formatJsonObject,
  getPaimonEndpoint,
  normalizePaimonForm,
  toPaimonForm,
  validateJsonObject,
} from '@/features/resource-center/lib/resource-center-forms';
import { getErrorMessage } from '@/lib/error-message';
import { cn } from '@/lib/utils';
import { PaimonBrowserSection } from '@/features/resource-center/components/paimon-browser-section';
import { toast } from '@/lib/toast';

export function PaimonConnectionsPanel() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const paimon = useListPaimonCatalogs();
  const createCatalog = useCreatePaimonCatalog();
  const updateCatalog = useUpdatePaimonCatalog();
  const deleteCatalog = useDeletePaimonCatalog();
  const checkCatalog = useCheckPaimonCatalog();
  const rows = useMemo(() => paimon.data?.list ?? [], [paimon.data?.list]);
  const requestedConnectionId = searchParams.get('connectionId');
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingCatalog, setEditingCatalog] = useState<PaimonCatalogResponse | null>(null);
  const [browsingCatalog, setBrowsingCatalog] = useState<PaimonCatalogResponse | null>(null);
  const [pendingDeleteCatalog, setPendingDeleteCatalog] = useState<PaimonCatalogResponse | null>(null);
  const [form, setForm] = useState<PaimonCatalogFormState>(emptyPaimonForm);

  useEffect(() => {
    if (!requestedConnectionId || !rows.length) return;
    const requested = rows.find((row) => String(row.id) === requestedConnectionId);
    if (!requested) return;
    // Open the requested catalog once its asynchronous list query resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelectedId(requested.id ?? null);
    setBrowsingCatalog((current) => current?.id === requested.id ? current : requested);
  }, [requestedConnectionId, rows]);

  function updateConnectionUrl(connectionId: number | null) {
    const params = new URLSearchParams(searchParams.toString());
    if (connectionId === null) params.delete('connectionId');
    else params.set('connectionId', String(connectionId));
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  function openCatalog(catalog: PaimonCatalogResponse) {
    setSelectedId(catalog.id ?? null);
    setBrowsingCatalog(catalog);
    if (catalog.id != null) updateConnectionUrl(catalog.id);
  }
  const filteredRows = useMemo(() => {
    const normalizedKeyword = keyword.trim().toLowerCase();
    if (!normalizedKeyword) return rows;
    return rows.filter((row) =>
      [row.catalogName, row.description, row.metastoreType, row.warehouse, getPaimonEndpoint(row.options), row.connectionStatus, row.status]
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
  const selectedCatalog = paginatedRows.find((row) => row.id === selectedId) ?? paginatedRows[0];
  const saving = createCatalog.isPending || updateCatalog.isPending || deleteCatalog.isPending || checkCatalog.isPending;
  const initialLoading = !paimon.data && (paimon.isLoading || paimon.isFetching);
  const autoCheckCatalog = useCallback(async (catalog: PaimonCatalogResponse) => {
    if (!catalog.id) return;
    await checkCatalog.mutateAsync({ id: catalog.id });
  }, [checkCatalog]);
  useAutoCheckUntestedConnections({
    enabled: !initialLoading,
    items: rows,
    onCheck: autoCheckCatalog,
    onRefetch: paimon.refetch,
  });

  function resetForm() {
    setForm(emptyPaimonForm);
  }

  function openCreate() {
    resetForm();
    setCreateOpen(true);
  }

  async function openEdit(catalog: PaimonCatalogResponse) {
    if (catalog.systemBuiltIn) return;
    if (!catalog.id) return;
    try {
      const detail = await getPaimonCatalog(catalog.id);
      setForm(toPaimonForm(detail));
      setEditingCatalog(catalog);
    } catch (error) {
      toast.error(getErrorMessage(error, '读取 Paimon Catalog 详情失败'));
    }
  }

  async function handleCreate() {
    try {
      await createCatalog.mutateAsync({ data: normalizePaimonForm(form) });
      toast.success(`Paimon Catalog「${form.catalogName}」已添加`);
      setCreateOpen(false);
      resetForm();
      await paimon.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '添加 Paimon Catalog 失败'));
    }
  }

  async function handleUpdate() {
    if (!editingCatalog?.id) return;
    try {
      await updateCatalog.mutateAsync({ id: editingCatalog.id, data: normalizePaimonForm(form) });
      toast.success(`Paimon Catalog「${form.catalogName}」已更新`);
      setEditingCatalog(null);
      resetForm();
      await paimon.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '更新 Paimon Catalog 失败'));
    }
  }

  async function handleDelete() {
    if (!pendingDeleteCatalog?.id) return;
    try {
      await deleteCatalog.mutateAsync({ id: pendingDeleteCatalog.id });
      toast.success(`Paimon Catalog「${pendingDeleteCatalog.catalogName}」已删除`);
      setPendingDeleteCatalog(null);
      if (selectedId === pendingDeleteCatalog.id) {
        setSelectedId(null);
      }
      await paimon.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '删除 Paimon Catalog 失败'));
    }
  }

  async function handleCheck(catalog: PaimonCatalogResponse) {
    if (!catalog.id) return;
    try {
      const ok = await checkCatalog.mutateAsync({ id: catalog.id });
      await paimon.refetch();
      if (ok) {
        toast.success(`Paimon Catalog「${catalog.catalogName}」S3 连通正常`);
        return;
      }
      toast.error(`Paimon Catalog「${catalog.catalogName}」S3 连通失败`);
    } catch (error) {
      await paimon.refetch();
      toast.error(getErrorMessage(error, '检测 Paimon Catalog 失败'));
    }
  }

  return (
    initialLoading ? <ResourcePanelSkeleton /> :
    <div className="grid gap-5">
      <div className="min-w-0 border border-border-subtle bg-white">
        <div className="flex flex-col gap-3 border-b border-border-subtle bg-gradient-to-br from-slate-50 to-white px-5 py-5 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Waves aria-hidden="true" className="h-5 w-5 text-primary" />
              <h3 className="text-lg font-bold text-foreground">Paimon 湖</h3>
            </div>
            <p className="mt-1 max-w-3xl text-sm font-medium leading-6 text-muted-foreground">
              维护 Paimon Catalog 和湖仓存储配置，并浏览 Catalog 下的库表元数据。
            </p>
          </div>
          <Button size="sm" variant="primary" className="shrink-0" onClick={openCreate}>添加 Paimon Catalog</Button>
        </div>
        <div className="border-b border-border-subtle p-4">
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={keyword}
              onChange={(event) => {
                setKeyword(event.target.value);
                setSelectedId(null);
                setPage(1);
              }}
              placeholder="搜索 Paimon Catalog"
              className="h-9 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-sm placeholder-slate-400 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
          </div>
        </div>
        <div className="overflow-hidden">
          <div className="w-full">
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,0.55fr)_minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,0.45fr)_minmax(0,0.45fr)_10rem] items-center gap-4 border-b border-border-subtle bg-slate-50/70 px-5 py-2 text-xs font-semibold text-slate-500">
              <span>名称</span>
              <span>Metastore</span>
              <span>S3 Endpoint</span>
              <span>Warehouse</span>
              <span className="text-right">连接状态</span>
              <span className="text-right">启用状态</span>
              <span className="text-right">操作</span>
            </div>
            {paginatedRows.length > 0 ? (
              paginatedRows.map((row) => {
                const selected = selectedCatalog?.id === row.id;
                return (
                  <div
                    key={row.id}
                    onClick={() => openCatalog(row)}
                    className={cn(
                      'grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_minmax(0,0.55fr)_minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,0.45fr)_minmax(0,0.45fr)_10rem] items-center gap-4 border-b border-border-subtle px-5 py-3 last:border-b-0 text-left text-sm transition-colors',
                      selected ? 'bg-primary/5' : 'hover:bg-slate-50',
                    )}
                  >
                    <ResourceNameCell
                      name={row.catalogName}
                      description={row.description}
                      badge={row.systemBuiltIn ? <Badge tone="info" className="shrink-0 text-[10px]">系统</Badge> : null}
                    />
                    <span className="min-w-0 break-words text-slate-600">{row.metastoreType}</span>
                    <span className="min-w-0 break-all text-slate-600">{getPaimonEndpoint(row.options) ?? '-'}</span>
                    <span className="min-w-0 break-all text-slate-600">{row.warehouse}</span>
                    <span className="text-right"><ConnectionStatusBadge status={connectionStatusLabel(row.connectionStatus)} /></span>
                    <span className="text-right"><ConnectionStatusBadge status={row.status === 'INACTIVE' ? '停用' : '启用'} /></span>
                    <span className="flex justify-end gap-2">
                      <ResourceActionButton
                        label="浏览"
                        onClick={(event) => {
                          event.stopPropagation();
                          openCatalog(row);
                        }}
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </ResourceActionButton>
                      <ResourceActionButton
                        disabled={saving}
                        label="测试 S3"
                        onClick={(event) => {
                          event.stopPropagation();
                          void handleCheck(row);
                        }}
                      >
                        <Activity className="h-3.5 w-3.5" />
                      </ResourceActionButton>
                      <ResourceActionButton
                        disabled={row.systemBuiltIn}
                        label={row.systemBuiltIn ? '系统内置 Catalog 不可编辑' : '编辑'}
                        onClick={(event) => {
                          event.stopPropagation();
                          void openEdit(row);
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </ResourceActionButton>
                      <ResourceActionButton
                        tone="danger"
                        disabled={row.systemBuiltIn}
                        label={row.systemBuiltIn ? '系统内置 Catalog 不可删除' : '删除'}
                        onClick={(event) => {
                          event.stopPropagation();
                          setPendingDeleteCatalog(row);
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
                {rows.length === 0 ? '暂无 Paimon Catalog，请添加真实连接。' : '没有匹配的 Catalog'}
              </div>
            )}
          </div>
        </div>
        <TablePagination
          disabled={paimon.isLoading || paimon.isFetching || saving}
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

      <PaimonFormModal
        disabled={saving}
        form={form}
        onFormChange={setForm}
        onOpenChange={setCreateOpen}
        onSubmit={handleCreate}
        open={createOpen}
        submitLabel="添加"
        title="添加 Paimon Catalog"
      />
      <PaimonFormModal
        disabled={saving}
        form={form}
        onFormChange={setForm}
        onOpenChange={(open) => {
          if (!open) setEditingCatalog(null);
        }}
        onSubmit={handleUpdate}
        open={Boolean(editingCatalog)}
        submitLabel="保存"
        title={`编辑 ${editingCatalog?.catalogName ?? ''}`}
      />
      <Modal
        bodyClassName="flex min-h-0 p-0"
        cancelLabel="关闭"
        size="fullscreen"
        onOpenChange={(open) => {
          if (!open) {
            setBrowsingCatalog(null);
            updateConnectionUrl(null);
          }
        }}
        open={Boolean(browsingCatalog)}
        showSubmit={false}
        title={`浏览 Paimon Catalog · ${browsingCatalog?.catalogName ?? ''}`}
      >
        <PaimonBrowserSection key={browsingCatalog?.id ?? 'none'} catalog={browsingCatalog ?? undefined} />
      </Modal>
      <ConfirmModal
        confirmLabel="删除"
        description={`删除后将移除 Paimon Catalog「${pendingDeleteCatalog?.catalogName ?? ''}」。`}
        onClose={() => setPendingDeleteCatalog(null)}
        onConfirm={handleDelete}
        open={Boolean(pendingDeleteCatalog)}
        title="删除 Paimon Catalog"
        tone="danger"
      />
    </div>
  );
}

function PaimonFormModal({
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
  form: PaimonCatalogFormState;
  onFormChange: (form: PaimonCatalogFormState) => void;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  open: boolean;
  submitLabel: string;
  title: string;
}) {
  const advancedOptionsError = validateJsonObject(form.advancedOptions);
  const canSubmit = Boolean(
    form.catalogName.trim()
    && form.metastoreType?.trim()
    && form.warehouse.trim()
    && !advancedOptionsError,
  );
  const formatAdvancedOptions = () => {
    if (advancedOptionsError) return;
    onFormChange({ ...form, advancedOptions: formatJsonObject(form.advancedOptions) });
  };

  return (
    <Modal disabled={disabled} submitDisabled={disabled || !canSubmit} onOpenChange={onOpenChange} open={open} submitLabel={submitLabel} title={title} onSubmit={onSubmit}>
      <div className="grid gap-4 md:grid-cols-2">
        <Field
          label="Catalog 名称"
          value={form.catalogName}
          onChange={(event) => onFormChange({ ...form, catalogName: event.target.value })}
          placeholder="paimon"
          required
          error={open && !form.catalogName.trim() ? '请输入 Catalog 名称' : undefined}
        />
        <SelectField
          label="Metastore"
          value={form.metastoreType}
          onValueChange={(value) => onFormChange({ ...form, metastoreType: value })}
          required
          options={[
            { label: 'filesystem', value: 'filesystem' },
            { label: 'hive', value: 'hive' },
            { label: 'jdbc', value: 'jdbc' },
            { label: 'rest', value: 'rest' },
          ]}
        />
        <div className="md:col-span-2">
          <Field
            label="Warehouse"
            value={form.warehouse}
            onChange={(event) => onFormChange({ ...form, warehouse: event.target.value })}
            placeholder="s3://rayflow-artifacts/lakehouse/default"
            required
            error={open && !form.warehouse.trim() ? '请输入 Warehouse' : undefined}
          />
        </div>
        <div className="md:col-span-2">
          <Field
            label="S3 Endpoint"
            value={form.s3Endpoint}
            onChange={(event) => onFormChange({ ...form, s3Endpoint: event.target.value })}
            placeholder="http://rustfs:9000"
          />
        </div>
        <Field
          label="S3 Access Key"
          value={form.s3AccessKey}
          onChange={(event) => onFormChange({ ...form, s3AccessKey: event.target.value })}
          placeholder="access key"
        />
        <Field
          label="S3 Secret Key"
          type="text"
          value={form.s3SecretKey}
          onChange={(event) => onFormChange({ ...form, s3SecretKey: event.target.value })}
          placeholder="secret key"
        />
        <SelectField
          label="Path Style Access"
          value={form.s3PathStyleAccess}
          onValueChange={(value) => onFormChange({ ...form, s3PathStyleAccess: value })}
          required
          options={[
            { label: 'true', value: 'true' },
            { label: 'false', value: 'false' },
          ]}
        />
        <SelectField
          label="启用状态"
          value={form.status}
          onValueChange={(value) => onFormChange({ ...form, status: value })}
          required
          options={[
            { label: '启用', value: 'ACTIVE' },
            { label: '停用', value: 'INACTIVE' },
          ]}
        />
        <div className="md:col-span-2">
          <Field
            label="描述"
            value={form.description ?? ''}
            onChange={(event) => onFormChange({ ...form, description: event.target.value })}
            placeholder="测试 Paimon Catalog"
          />
        </div>
        <div className="md:col-span-2">
          <div className="relative">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="absolute right-0 top-0 z-10 h-6 px-2 text-[11px]"
              disabled={!form.advancedOptions.trim() || Boolean(advancedOptionsError)}
              onClick={formatAdvancedOptions}
            >
              格式化 JSON
            </Button>
            <Textarea
              className="min-h-40 resize-y font-mono text-[13px]"
              label="高级 Options(JSON)"
              value={form.advancedOptions}
              onBlur={formatAdvancedOptions}
              onChange={(event) => onFormChange({ ...form, advancedOptions: event.target.value })}
              placeholder={'{\n  "fs.s3a.connection.timeout": "600"\n}'}
              spellCheck={false}
              error={advancedOptionsError}
              hint="输入 JSON 对象，失焦后自动格式化。"
            />
          </div>
        </div>
      </div>
    </Modal>
  );
}
