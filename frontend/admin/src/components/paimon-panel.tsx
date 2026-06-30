'use client';

import { useMemo, useState, useEffect } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  Activity,
  ChevronRight,
  Pencil,
  Trash2,
} from 'lucide-react';
import {
  type PaimonCatalog,
  type PaimonCatalogRequest,
  useCheckPaimonCatalog,
  useCreatePaimonCatalog,
  useDeletePaimonCatalog,
  useGetPaimonCatalog,
  useListPaimonCatalogs,
  useUpdatePaimonCatalog,
} from '@/lib/sdk';
import { getToken } from '@/lib/auth';
import { Badge, Button, Card, Field, Modal, Textarea } from '@/components/ui';
import { DataTable } from '@/components/data-table';
import { toast } from 'sonner';

function statusTone(status?: string): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  if (!status) return 'neutral';
  if (['RUNNING', 'UP', 'ACTIVE'].includes(status)) return 'success';
  if (['CREATED', 'PENDING', 'STOPPED'].includes(status)) return 'warning';
  if (['FAILED', 'UNREACHABLE', 'ERROR'].includes(status)) return 'danger';
  return 'info';
}

function statusLabel(status?: string) {
  if (!status) return '未知';
  if (status === 'ACTIVE') return '启用';
  if (status === 'INACTIVE') return '停用';
  return status;
}

const emptyForm: PaimonCatalogRequest = {
  catalogName: '',
  warehouse: '',
  metastoreType: 'filesystem',
  options: '',
  status: 'ACTIVE',
  description: '',
};

function toForm(catalog: Pick<PaimonCatalog, 'catalogName' | 'warehouse' | 'metastoreType' | 'options' | 'status' | 'description'>): PaimonCatalogRequest {
  return {
    catalogName: catalog.catalogName ?? '',
    warehouse: catalog.warehouse ?? '',
    metastoreType: catalog.metastoreType ?? 'filesystem',
    options: catalog.options ?? '',
    status: catalog.status ?? 'ACTIVE',
    description: catalog.description ?? '',
  };
}

function normalizeForm(form: PaimonCatalogRequest): PaimonCatalogRequest {
  return {
    catalogName: form.catalogName.trim(),
    warehouse: form.warehouse.trim(),
    metastoreType: form.metastoreType || 'filesystem',
    options: form.options?.trim() || undefined,
    status: form.status || 'ACTIVE',
    description: form.description?.trim() || undefined,
  };
}

function validateOptions(options?: string) {
  if (!options) return null;
  try {
    JSON.parse(options);
    return null;
  } catch {
    return '配置参数必须是合法 JSON';
  }
}

export function PaimonPanel() {
  const [hasToken, setHasToken] = useState(false);

  useEffect(() => {
    setHasToken(Boolean(getToken()));
    const syncToken = () => setHasToken(Boolean(getToken()));
    window.addEventListener('storage', syncToken);
    window.addEventListener('rayflow-auth-change', syncToken);
    return () => {
      window.removeEventListener('storage', syncToken);
      window.removeEventListener('rayflow-auth-change', syncToken);
    };
  }, []);

  const paimon = useListPaimonCatalogs({ query: { enabled: hasToken } });
  const createCatalog = useCreatePaimonCatalog();
  const updateCatalog = useUpdatePaimonCatalog();
  const deleteCatalog = useDeletePaimonCatalog();
  const checkCatalog = useCheckPaimonCatalog();

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<PaimonCatalogRequest>(emptyForm);
  const [editingCatalog, setEditingCatalog] = useState<PaimonCatalog | null>(null);
  const [editForm, setEditForm] = useState<PaimonCatalogRequest>(emptyForm);
  const [formError, setFormError] = useState<string | null>(null);

  const editingCatalogDetail = useGetPaimonCatalog(editingCatalog?.id ?? 0, {
    query: { enabled: hasToken && Boolean(editingCatalog?.id), retry: false },
  });
  const currentCatalogs = paimon.data ?? [];

  const saving = createCatalog.isPending || updateCatalog.isPending || deleteCatalog.isPending;
  const activeCount = currentCatalogs.filter((catalog) => catalog.status === 'ACTIVE').length;

  function openCreate() {
    setCreateForm(emptyForm);
    setFormError(null);
    setCreateOpen(true);
  }

  function openEdit(catalog: PaimonCatalog) {
    setEditForm(toForm(catalog));
    setFormError(null);
    setEditingCatalog(catalog);
  }

  useEffect(() => {
    if (editingCatalogDetail.data) {
      setEditForm(toForm(editingCatalogDetail.data));
    }
  }, [editingCatalogDetail.data]);

  async function handleCreate() {
    const data = normalizeForm(createForm);
    const validationError = validateOptions(data.options);
    if (validationError) {
      setFormError(validationError);
      return;
    }
    setFormError(null);
    await createCatalog.mutateAsync({ data });
    setCreateOpen(false);
    setCreateForm(emptyForm);
    void paimon.refetch();
  }

  async function handleUpdate() {
    if (!editingCatalog?.id) return;
    const data = normalizeForm(editForm);
    const validationError = validateOptions(data.options);
    if (validationError) {
      setFormError(validationError);
      return;
    }
    setFormError(null);
    await updateCatalog.mutateAsync({ id: editingCatalog.id, data });
    setEditingCatalog(null);
    setEditForm(emptyForm);
    void paimon.refetch();
  }

  async function handleDelete(catalog: PaimonCatalog) {
    if (!catalog.id) return;
    if (!window.confirm(`确认删除 Catalog「${catalog.catalogName ?? catalog.id}」？`)) return;
    await deleteCatalog.mutateAsync({ id: catalog.id });
    if (editingCatalog?.id === catalog.id) {
      setEditingCatalog(null);
    }
    void paimon.refetch();
  }

  async function handleCheck(catalog: PaimonCatalog) {
    if (!catalog.id) return;
    const ok = await checkCatalog.mutateAsync({ id: catalog.id });
    if (ok) {
      toast.success(`Catalog「${catalog.catalogName ?? catalog.id}」连通正常`);
      return;
    }
    toast.error(`Catalog「${catalog.catalogName ?? catalog.id}」连通失败`);
  }

  return (
    <div className="space-y-5">
      <section className="grid gap-4 md:grid-cols-3">
        <Card className="p-4">
          <div className="text-sm text-slate-500 font-semibold">Catalogs</div>
          <div className="mt-2 text-2xl font-bold text-slate-900">{currentCatalogs.length}</div>
          <div className="mt-1 text-xs text-slate-400 font-semibold">湖仓入口</div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-slate-500 font-semibold">Warehouse</div>
          <div className="mt-2 text-2xl font-bold text-slate-900">{currentCatalogs.filter((catalog) => catalog.warehouse).length}</div>
          <div className="mt-1 text-xs text-slate-400 font-semibold">已配置路径</div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-slate-500 font-semibold">启用中</div>
          <div className="mt-2 text-2xl font-bold text-slate-900">{activeCount}</div>
          <div className="mt-1 text-xs text-slate-400 font-semibold">可用 Catalog</div>
        </Card>
      </section>

      <Card className="p-5">
        <div className="mb-5 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">Catalog 管理</h2>
            <p className="text-sm text-slate-500 font-medium">登记 Catalog、Warehouse 和对象存储连接参数。</p>
          </div>
          <Button onClick={openCreate} variant="primary" className="rounded-lg">
            新建 Catalog
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
        <PaimonTable
          checking={checkCatalog.isPending}
          data={currentCatalogs}
          deleting={deleteCatalog.isPending}
          onCheck={handleCheck}
          onDelete={handleDelete}
          onEdit={openEdit}
        />
      </Card>

      <Modal disabled={saving} onOpenChange={setCreateOpen} onSubmit={handleCreate} open={createOpen} submitLabel="创建 Catalog" title="新建 Paimon Catalog">
        <PaimonCatalogForm error={formError} form={createForm} onChange={setCreateForm} />
      </Modal>

      <Modal
        disabled={saving}
        onOpenChange={(open) => {
          if (!open) setEditingCatalog(null);
        }}
        onSubmit={handleUpdate}
        open={Boolean(editingCatalog)}
        submitLabel="保存 Catalog"
        title={`编辑 Catalog · ${editingCatalog?.catalogName ?? ''}`}
      >
        <PaimonCatalogForm
          error={formError}
          form={editForm}
          loading={editingCatalogDetail.isLoading}
          onChange={setEditForm}
        />
      </Modal>
    </div>
  );
}

function PaimonCatalogForm({
  error,
  form,
  loading = false,
  onChange,
}: {
  error?: string | null;
  form: PaimonCatalogRequest;
  loading?: boolean;
  onChange: (form: PaimonCatalogRequest) => void;
}) {
  if (loading) {
    return (
      <div className="space-y-3">
        <div className="h-9 animate-pulse rounded-lg bg-slate-100" />
        <div className="h-9 animate-pulse rounded-lg bg-slate-100" />
        <div className="h-24 animate-pulse rounded-lg bg-slate-100" />
        <div className="h-56 animate-pulse rounded-lg bg-slate-100" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2">
        <Field
          label="Catalog 名称"
          onChange={(event) => onChange({ ...form, catalogName: event.target.value })}
          placeholder="lakehouse_prod"
          value={form.catalogName}
        />
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold text-slate-500">Metastore 类型</span>
          <select
            className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10"
            onChange={(event) => onChange({ ...form, metastoreType: event.target.value })}
            value={form.metastoreType}
          >
            <option value="filesystem">filesystem</option>
            <option value="hive">hive</option>
            <option value="jdbc">jdbc</option>
            <option value="rest">rest</option>
          </select>
        </label>
        <div className="md:col-span-2">
          <Field
            label="Warehouse"
            onChange={(event) => onChange({ ...form, warehouse: event.target.value })}
            placeholder="s3://warehouse/paimon"
            value={form.warehouse}
          />
        </div>
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold text-slate-500">状态</span>
          <select
            className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10"
            onChange={(event) => onChange({ ...form, status: event.target.value })}
            value={form.status}
          >
            <option value="ACTIVE">启用</option>
            <option value="INACTIVE">停用</option>
          </select>
        </label>
        <div className="md:col-span-2">
          <Textarea
            className="min-h-24 resize-y"
            label="描述"
            onChange={(event) => onChange({ ...form, description: event.target.value })}
            placeholder="生产湖仓 Catalog"
            value={form.description ?? ''}
          />
        </div>
        <div className="md:col-span-2">
          <Textarea
            className="min-h-64 resize-y font-mono text-[13px]"
            label="Options(JSON)"
            onChange={(event) => onChange({ ...form, options: event.target.value })}
            placeholder={'{\n  "s3.endpoint": "https://..."\n}'}
            spellCheck={false}
            value={form.options ?? ''}
          />
        </div>
      </div>
      {error ? <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{error}</div> : null}
    </div>
  );
}

function PaimonTable({
  checking,
  data,
  deleting,
  onCheck,
  onDelete,
  onEdit,
}: {
  checking?: boolean;
  data: PaimonCatalog[];
  deleting?: boolean;
  onCheck?: (row: PaimonCatalog) => void;
  onDelete?: (row: PaimonCatalog) => void;
  onEdit?: (row: PaimonCatalog) => void;
}) {
  const columns = useMemo<ColumnDef<PaimonCatalog>[]>(
    () => [
      { accessorKey: 'catalogName', header: '目录名称' },
      { accessorKey: 'metastoreType', header: '元数据类型 (Metastore)' },
      { accessorKey: 'warehouse', header: '仓库路径 (Warehouse)' },
      {
        accessorKey: 'status',
        header: '状态',
        cell: ({ row }) => <Badge tone={statusTone(row.original.status)}>{statusLabel(row.original.status)}</Badge>,
      },
      ...(onEdit
        ? [{
            id: 'actions',
            header: '操作',
            cell: ({ row }) => (
              <div className="flex items-center gap-2">
                <Button disabled={checking} onClick={() => onCheck?.(row.original)} variant="secondary" className="h-8 rounded-lg px-2.5 text-xs">
                  <Activity className="h-3.5 w-3.5" />
                  测试连通性
                </Button>
                <Button onClick={() => onEdit(row.original)} className="h-8 rounded-lg px-2.5 text-xs">
                  <Pencil className="h-3.5 w-3.5" />
                  编辑
                </Button>
                <Button disabled={deleting} onClick={() => onDelete?.(row.original)} variant="ghost" className="h-8 rounded-lg px-2.5 text-xs text-rose-600 hover:text-rose-700">
                  <Trash2 className="h-3.5 w-3.5" />
                  删除
                </Button>
              </div>
            ),
          } satisfies ColumnDef<PaimonCatalog>]
        : []),
    ],
    [checking, deleting, onCheck, onDelete, onEdit],
  );
  return <DataTable columns={columns} data={data} searchPlaceholder="搜索目录" />;
}
