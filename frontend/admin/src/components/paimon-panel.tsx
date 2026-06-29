'use client';

import { useMemo, useState, useEffect } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ChevronRight,
} from 'lucide-react';
import {
  type PaimonCatalog,
  useListPaimonCatalogs,
} from '@/lib/sdk';
import { getToken } from '@/lib/auth';
import { Badge, Button, Card, Field, Modal } from '@/components/ui';
import { DataTable } from '@/components/data-table';

function statusTone(status?: string): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  if (!status) return 'neutral';
  if (['RUNNING', 'UP', 'ACTIVE'].includes(status)) return 'success';
  if (['CREATED', 'PENDING', 'STOPPED'].includes(status)) return 'warning';
  if (['FAILED', 'UNREACHABLE', 'ERROR'].includes(status)) return 'danger';
  return 'info';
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
  const currentCatalogs = paimon.data ?? [];

  const [createOpen, setCreateOpen] = useState(false);
  const [editingCatalog, setEditingCatalog] = useState<PaimonCatalog | null>(null);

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
          <div className="text-sm text-slate-500 font-semibold">治理策略</div>
          <div className="mt-2 text-2xl font-bold text-slate-900">快照</div>
          <div className="mt-1 text-xs text-slate-400 font-semibold">保留与清理</div>
        </Card>
      </section>

      <Card className="p-5">
        <div className="mb-5 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">Catalog 管理</h2>
            <p className="text-sm text-slate-500 font-medium">登记 Catalog、Warehouse 和对象存储连接参数。</p>
          </div>
          <Button onClick={() => setCreateOpen(true)} variant="primary" className="rounded-lg">
            新建 Catalog
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
        <PaimonTable data={currentCatalogs} onEdit={setEditingCatalog} />
      </Card>

      <Modal onOpenChange={setCreateOpen} open={createOpen} submitLabel="创建 Catalog" title="新建 Paimon Catalog">
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Catalog 名称" placeholder="lakehouse_prod" />
          <Field label="Metastore 类型" placeholder="filesystem / hive / jdbc" />
          <Field label="Warehouse" placeholder="s3://warehouse/paimon" />
          <Field label="配置参数" placeholder='{"s3.endpoint":"..."}' />
        </div>
      </Modal>

      <Modal onOpenChange={(open) => !open && setEditingCatalog(null)} open={Boolean(editingCatalog)} submitLabel="保存 Catalog" title={`编辑 Catalog · ${editingCatalog?.catalogName ?? ''}`}>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Catalog 名称" placeholder={editingCatalog?.catalogName ?? 'lakehouse_prod'} />
          <Field label="Metastore 类型" placeholder={editingCatalog?.metastoreType ?? 'filesystem'} />
          <Field label="Warehouse" placeholder={editingCatalog?.warehouse ?? 's3://warehouse/paimon'} />
          <Field label="Options" placeholder={editingCatalog?.options ?? '{"key":"value"}'} />
        </div>
      </Modal>
    </div>
  );
}

function PaimonTable({ data, onEdit }: { data: PaimonCatalog[]; onEdit?: (row: PaimonCatalog) => void }) {
  const columns = useMemo<ColumnDef<PaimonCatalog>[]>(
    () => [
      { accessorKey: 'catalogName', header: '目录名称' },
      { accessorKey: 'metastoreType', header: '元数据类型 (Metastore)' },
      { accessorKey: 'warehouse', header: '仓库路径 (Warehouse)' },
      {
        accessorKey: 'status',
        header: '状态',
        cell: ({ row }) => <Badge tone={statusTone(row.original.status)}>{row.original.status ?? 'UNKNOWN'}</Badge>,
      },
      ...(onEdit
        ? [{
            id: 'actions',
            header: '操作',
            cell: ({ row }) => <Button onClick={() => onEdit(row.original)} className="rounded-lg">编辑</Button>,
          } satisfies ColumnDef<PaimonCatalog>]
        : []),
    ],
    [onEdit],
  );
  return <DataTable columns={columns} data={data} searchPlaceholder="搜索目录" />;
}
