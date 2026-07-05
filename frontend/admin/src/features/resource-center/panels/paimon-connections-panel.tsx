'use client';

import { useMemo, useState } from 'react';
import { Database, Search } from 'lucide-react';
import {
  type PaimonCatalogResponse,
  useCheckPaimonCatalog,
  useCreatePaimonCatalog,
  useDeletePaimonCatalog,
  useListPaimonCatalogs,
  useUpdatePaimonCatalog,
} from '@/shared/api/generated';
import { Button, ConfirmModal, Field, Modal, SelectField, Textarea } from '@/components/ui';
import { ConnectionStatusBadge } from '@/features/resource-center/components/connection-status-badge';
import { ResourcePanelSkeleton } from '@/features/resource-center/components/resource-panel-skeleton';
import {
  type PaimonCatalogFormState,
  connectionStatusLabel,
  emptyPaimonForm,
  getPaimonEndpoint,
  getStringOption,
  normalizePaimonForm,
  parseJsonObject,
  toPaimonForm,
} from '@/features/resource-center/lib/resource-center-forms';
import { getErrorMessage } from '@/lib/error-message';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';

export function PaimonConnectionsPanel() {
  const paimon = useListPaimonCatalogs(undefined, { query: { refetchOnMount: 'always' } });
  const createCatalog = useCreatePaimonCatalog();
  const updateCatalog = useUpdatePaimonCatalog();
  const deleteCatalog = useDeletePaimonCatalog();
  const checkCatalog = useCheckPaimonCatalog();
  const rows = useMemo(() => paimon.data?.list ?? [], [paimon.data?.list]);
  const [keyword, setKeyword] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingCatalog, setEditingCatalog] = useState<PaimonCatalogResponse | null>(null);
  const [pendingDeleteCatalog, setPendingDeleteCatalog] = useState<PaimonCatalogResponse | null>(null);
  const [form, setForm] = useState<PaimonCatalogFormState>(emptyPaimonForm);
  const filteredRows = useMemo(() => {
    const normalizedKeyword = keyword.trim().toLowerCase();
    if (!normalizedKeyword) return rows;
    return rows.filter((row) =>
      [row.catalogName, row.metastoreType, row.warehouse, getPaimonEndpoint(row.options), row.status]
        .join(' ')
        .toLowerCase()
        .includes(normalizedKeyword),
    );
  }, [keyword, rows]);
  const selectedCatalog = filteredRows.find((row) => row.id === selectedId) ?? filteredRows[0];
  const saving = createCatalog.isPending || updateCatalog.isPending || deleteCatalog.isPending || checkCatalog.isPending;
  const metastoreTypes = useMemo(() => new Set(rows.map((row) => row.metastoreType).filter(Boolean)), [rows]);
  const initialLoading = !paimon.data && (paimon.isLoading || paimon.isFetching);

  function resetForm() {
    setForm(emptyPaimonForm);
  }

  function openCreate() {
    resetForm();
    setCreateOpen(true);
  }

  function openEdit(catalog: PaimonCatalogResponse) {
    setForm(toPaimonForm(catalog));
    setEditingCatalog(catalog);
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

  async function handleCheck() {
    if (!selectedCatalog?.id) return;
    try {
      const ok = await checkCatalog.mutateAsync({ id: selectedCatalog.id });
      await paimon.refetch();
      if (ok) {
        toast.success(`Paimon Catalog「${selectedCatalog.catalogName}」S3 连通正常`);
        return;
      }
      toast.error(`Paimon Catalog「${selectedCatalog.catalogName}」S3 连通失败`);
    } catch (error) {
      await paimon.refetch();
      toast.error(getErrorMessage(error, '检测 Paimon Catalog 失败'));
    }
  }

  return (
    initialLoading ? <ResourcePanelSkeleton /> :
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="min-w-0 border border-border-subtle bg-white">
        <div className="flex flex-col gap-3 border-b border-border-subtle px-5 py-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-primary" />
            <h3 className="text-base font-bold text-foreground">Paimon Catalog</h3>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" disabled={!selectedCatalog || saving} onClick={handleCheck}>测试 S3</Button>
            <Button size="sm" variant="primary" onClick={openCreate}>添加 Paimon Catalog</Button>
          </div>
        </div>
        <div className="grid gap-3 border-b border-border-subtle p-5 md:grid-cols-3">
          {[
            ['Catalog', String(rows.length)],
            ['启用', String(rows.filter((row) => row.status === 'ACTIVE').length)],
            ['Metastore', String(metastoreTypes.size)],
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
              placeholder="搜索 Paimon Catalog"
              className="h-9 w-full rounded-lg border border-border-subtle bg-white pl-9 pr-3 text-sm font-medium outline-none transition focus:border-primary/40 focus:ring-2 focus:ring-primary/10"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <div className="min-w-[880px]">
            <div className="grid grid-cols-[1fr_0.8fr_1.4fr_1.5fr_6rem] bg-slate-50 px-4 py-2.5 text-xs font-bold text-muted-foreground">
              <span>名称</span>
              <span>Metastore</span>
              <span>S3 Endpoint</span>
              <span>Warehouse</span>
              <span className="text-right">状态</span>
            </div>
            {filteredRows.length > 0 ? (
              filteredRows.map((row) => {
                const selected = selectedCatalog?.id === row.id;
                return (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => setSelectedId(row.id ?? null)}
                    className={cn(
                      'grid w-full grid-cols-[1fr_0.8fr_1.4fr_1.5fr_6rem] border-t border-border-subtle px-4 py-3 text-left text-sm transition-colors',
                      selected ? 'bg-primary/5' : 'hover:bg-slate-50',
                    )}
                  >
                    <div className="min-w-0 flex flex-col justify-center">
                      <span className="truncate font-bold text-slate-900">{row.catalogName}</span>
                      {row.description ? (
                        <span className="truncate text-xs text-slate-400 font-medium mt-0.5" title={row.description}>
                          {row.description}
                        </span>
                      ) : null}
                    </div>
                    <span className="min-w-0 truncate text-slate-600">{row.metastoreType}</span>
                    <span className="min-w-0 truncate text-slate-600">{getPaimonEndpoint(row.options) ?? '-'}</span>
                    <span className="min-w-0 truncate text-slate-600">{row.warehouse}</span>
                    <span className="text-right"><ConnectionStatusBadge status={connectionStatusLabel(row.status)} /></span>
                  </button>
                );
              })
            ) : (
              <div className="border-t border-border-subtle px-4 py-10 text-center text-sm font-medium text-muted-foreground">
                {rows.length === 0 ? '暂无 Paimon Catalog，请添加真实连接。' : '没有匹配的 Catalog'}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="border border-border-subtle bg-white p-5">
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-4">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">当前选择</div>
            <div className="mt-1 text-base font-bold text-foreground">{selectedCatalog?.catalogName ?? '-'}</div>
          </div>
          {selectedCatalog ? <ConnectionStatusBadge status={connectionStatusLabel(selectedCatalog.status)} /> : null}
        </div>
        <div className="mt-4 space-y-3">
          {[
            ['描述', selectedCatalog?.description ?? '-'],
            ['Metastore', selectedCatalog?.metastoreType ?? '-'],
            ['S3 Endpoint', getPaimonEndpoint(selectedCatalog?.options) ?? '-'],
            ['Warehouse', selectedCatalog?.warehouse ?? '-'],
            ['Access Key', getStringOption(parseJsonObject(selectedCatalog?.options), 's3.access-key') ? '已配置' : '-'],
            ['Path Style', getStringOption(parseJsonObject(selectedCatalog?.options), 's3.path.style.access') || '-'],
          ].map(([label, value]) => (
            <div key={label} className="flex items-start justify-between gap-4 text-sm">
              <span className="shrink-0 text-muted-foreground">{label}</span>
              <span className="min-w-0 break-words text-right font-semibold text-slate-700">{value}</span>
            </div>
          ))}
        </div>
        <div className="mt-5 grid grid-cols-2 gap-2">
          <Button size="sm" disabled={!selectedCatalog} onClick={() => selectedCatalog && openEdit(selectedCatalog)}>编辑</Button>
          <Button size="sm" variant="ghost" disabled={!selectedCatalog} onClick={() => selectedCatalog && setPendingDeleteCatalog(selectedCatalog)}>删除</Button>
        </div>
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
  return (
    <Modal disabled={disabled} onOpenChange={onOpenChange} open={open} submitLabel={submitLabel} title={title} onSubmit={onSubmit}>
      <div className="grid gap-4 md:grid-cols-2">
        <Field
          label="Catalog 名称"
          value={form.catalogName}
          onChange={(event) => onFormChange({ ...form, catalogName: event.target.value })}
          placeholder="paimon"
        />
        <SelectField
          label="Metastore"
          value={form.metastoreType}
          onValueChange={(value) => onFormChange({ ...form, metastoreType: value })}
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
            placeholder="s3://rayflow-lake/paimon"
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
          type="password"
          value={form.s3SecretKey}
          onChange={(event) => onFormChange({ ...form, s3SecretKey: event.target.value })}
          placeholder="secret key"
        />
        <SelectField
          label="Path Style Access"
          value={form.s3PathStyleAccess}
          onValueChange={(value) => onFormChange({ ...form, s3PathStyleAccess: value })}
          options={[
            { label: 'true', value: 'true' },
            { label: 'false', value: 'false' },
          ]}
        />
        <SelectField
          label="状态"
          value={form.status}
          onValueChange={(value) => onFormChange({ ...form, status: value })}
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
          <Textarea
            className="min-h-32 resize-y font-mono text-[13px]"
            label="高级 Options(JSON)"
            value={form.advancedOptions}
            onChange={(event) => onFormChange({ ...form, advancedOptions: event.target.value })}
            placeholder={'{\n  "fs.s3a.connection.timeout": "600"\n}'}
            spellCheck={false}
          />
        </div>
      </div>
    </Modal>
  );
}
