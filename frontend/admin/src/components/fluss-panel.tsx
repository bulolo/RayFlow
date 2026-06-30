'use client';

import { useMemo, useState, useEffect } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ChevronRight,
  Pencil,
  Trash2,
  Activity,
  Plus,
} from 'lucide-react';
import {
  type FlussCatalog,
  type FlussCatalogRequest,
  type FlussTopic,
  type FlussTopicRequest,
  useListFlussCatalogs,
  useCreateFlussCatalog,
  useUpdateFlussCatalog,
  useDeleteFlussCatalog,
  useCheckFlussCatalog,
  useListFlussTopics,
  useCreateFlussTopic,
  useUpdateFlussTopic,
  useDeleteFlussTopic,
} from '@/lib/sdk';
import { getToken } from '@/lib/auth';
import { Badge, Button, Card, Field, Modal } from '@/components/ui';
import { DataTable } from '@/components/data-table';
import { toast } from 'sonner';

function statusTone(status?: string): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  if (!status) return 'neutral';
  if (['RUNNING', 'UP', 'ACTIVE'].includes(status)) return 'success';
  if (['CREATED', 'PENDING', 'STOPPED'].includes(status)) return 'warning';
  if (['FAILED', 'UNREACHABLE', 'ERROR'].includes(status)) return 'danger';
  return 'info';
}

const emptyCatalogForm: FlussCatalogRequest = {
  catalogName: '',
  bootstrapServers: '',
  defaultDatabase: 'default',
  status: 'ACTIVE',
  description: '',
};

const emptyTopicForm = (catalogId: number): FlussTopicRequest => ({
  catalogId,
  topicName: '',
  namespaceName: 'default',
  bucketCount: 6,
  replicationFactor: 3,
  status: 'ACTIVE',
  description: '',
});

export function FlussPanel() {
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

  // 1. Fluss Catalog Query & Mutations
  const catalogListQuery = useListFlussCatalogs({ query: { enabled: hasToken } });
  const createCatalog = useCreateFlussCatalog();
  const updateCatalog = useUpdateFlussCatalog();
  const deleteCatalog = useDeleteFlussCatalog();
  const checkCatalog = useCheckFlussCatalog();

  const currentCatalogs = catalogListQuery.data ?? [];
  const activeCatalogsCount = currentCatalogs.filter((c) => c.status === 'ACTIVE').length;

  const [activeCatalog, setActiveCatalog] = useState<FlussCatalog | null>(null);

  // Auto select first catalog if none active
  useEffect(() => {
    if (!activeCatalog && currentCatalogs.length > 0) {
      setActiveCatalog(currentCatalogs[0]);
    }
  }, [currentCatalogs, activeCatalog]);

  // 2. Fluss Topic Query & Mutations (Filtered by activeCatalog.id)
  const topicListQuery = useListFlussTopics(
    activeCatalog?.id ? { catalogId: activeCatalog.id } : undefined,
    {
      query: {
        enabled: hasToken && Boolean(activeCatalog?.id),
      },
    }
  );
  
  const createTopic = useCreateFlussTopic();
  const updateTopic = useUpdateFlussTopic();
  const deleteTopic = useDeleteFlussTopic();

  const currentTopics = topicListQuery.data ?? [];
  const totalBuckets = currentTopics.reduce((sum, t) => sum + (t.bucketCount ?? 0), 0);

  // 3. Modal States
  const [catalogCreateOpen, setCatalogCreateOpen] = useState(false);
  const [catalogCreateForm, setCatalogCreateForm] = useState<FlussCatalogRequest>(emptyCatalogForm);
  const [editingCatalog, setEditingCatalog] = useState<FlussCatalog | null>(null);
  const [catalogEditForm, setCatalogEditForm] = useState<FlussCatalogRequest>(emptyCatalogForm);

  const [topicCreateOpen, setTopicCreateOpen] = useState(false);
  const [topicCreateForm, setTopicCreateForm] = useState<FlussTopicRequest>(emptyTopicForm(0));
  const [editingTopic, setEditingTopic] = useState<FlussTopic | null>(null);
  const [topicEditForm, setTopicEditForm] = useState<FlussTopicRequest>(emptyTopicForm(0));

  useEffect(() => {
    if (editingCatalog) {
      setCatalogEditForm({
        catalogName: editingCatalog.catalogName ?? '',
        bootstrapServers: editingCatalog.bootstrapServers ?? '',
        defaultDatabase: editingCatalog.defaultDatabase ?? 'default',
        status: editingCatalog.status ?? 'ACTIVE',
        description: editingCatalog.description ?? '',
      });
    }
  }, [editingCatalog]);

  useEffect(() => {
    if (editingTopic && activeCatalog?.id) {
      setTopicEditForm({
        catalogId: activeCatalog.id,
        topicName: editingTopic.topicName ?? '',
        namespaceName: editingTopic.namespaceName ?? 'default',
        bucketCount: editingTopic.bucketCount ?? 6,
        replicationFactor: editingTopic.replicationFactor ?? 3,
        status: editingTopic.status ?? 'ACTIVE',
        description: editingTopic.description ?? '',
      });
    }
  }, [editingTopic, activeCatalog]);

  const savingCatalog = createCatalog.isPending || updateCatalog.isPending || deleteCatalog.isPending;
  const savingTopic = createTopic.isPending || updateTopic.isPending || deleteTopic.isPending;

  // 4. Catalog Handlers
  async function handleCreateCatalog() {
    if (!catalogCreateForm.catalogName || !catalogCreateForm.bootstrapServers) {
      toast.error('名称和连接地址不能为空');
      return;
    }
    try {
      await createCatalog.mutateAsync({ data: catalogCreateForm });
      catalogListQuery.refetch();
      setCatalogCreateOpen(false);
      setCatalogCreateForm(emptyCatalogForm);
      toast.success(`Catalog「${catalogCreateForm.catalogName}」注册成功`);
    } catch (err: any) {
      toast.error(err.response?.data?.message || '添加 Catalog 失败');
    }
  }

  async function handleUpdateCatalog() {
    if (!editingCatalog?.id) return;
    if (!catalogEditForm.catalogName || !catalogEditForm.bootstrapServers) {
      toast.error('名称和连接地址不能为空');
      return;
    }
    try {
      await updateCatalog.mutateAsync({ id: editingCatalog.id, data: catalogEditForm });
      catalogListQuery.refetch();
      setEditingCatalog(null);
      toast.success(`Catalog「${catalogEditForm.catalogName}」更新成功`);
    } catch (err: any) {
      toast.error(err.response?.data?.message || '更新 Catalog 失败');
    }
  }

  async function handleDeleteCatalog(catalog: FlussCatalog) {
    if (!catalog.id) return;
    if (!window.confirm(`确认删除 Fluss Catalog「${catalog.catalogName ?? catalog.id}」？`)) return;
    try {
      await deleteCatalog.mutateAsync({ id: catalog.id });
      catalogListQuery.refetch();
      if (activeCatalog?.id === catalog.id) {
        setActiveCatalog(null);
      }
      toast.success(`Catalog「${catalog.catalogName}」已删除`);
    } catch (err: any) {
      toast.error(err.response?.data?.message || '删除 Catalog 失败');
    }
  }

  async function handleCheckCatalog(catalog: FlussCatalog) {
    if (!catalog.id) return;
    try {
      const ok = await checkCatalog.mutateAsync({ id: catalog.id });
      if (ok) {
        toast.success(`Catalog「${catalog.catalogName}」连接正常`);
      } else {
        toast.error(`Catalog「${catalog.catalogName}」连接失败，请检查服务地址`);
      }
    } catch (err: any) {
      toast.error('连通性测试异常');
    }
  }

  // 5. Topic Handlers
  async function handleCreateTopic() {
    if (!topicCreateForm.topicName) {
      toast.error('流表名称 (Topic) 不能为空');
      return;
    }
    try {
      await createTopic.mutateAsync({ data: topicCreateForm });
      topicListQuery.refetch();
      setTopicCreateOpen(false);
      toast.success(`流表「${topicCreateForm.topicName}」创建成功`);
    } catch (err: any) {
      toast.error(err.response?.data?.message || '创建流表失败');
    }
  }

  async function handleUpdateTopic() {
    if (!editingTopic?.id) return;
    if (!topicEditForm.topicName) {
      toast.error('流表名称 (Topic) 不能为空');
      return;
    }
    try {
      await updateTopic.mutateAsync({ id: editingTopic.id, data: topicEditForm });
      topicListQuery.refetch();
      setEditingTopic(null);
      toast.success(`流表「${topicEditForm.topicName}」修改成功`);
    } catch (err: any) {
      toast.error(err.response?.data?.message || '更新流表失败');
    }
  }

  async function handleDeleteTopic(topic: FlussTopic) {
    if (!topic.id) return;
    if (!window.confirm(`确认删除流表「${topic.topicName ?? topic.id}」？`)) return;
    try {
      await deleteTopic.mutateAsync({ id: topic.id });
      topicListQuery.refetch();
      toast.success(`流表「${topic.topicName}」已删除`);
    } catch (err: any) {
      toast.error(err.response?.data?.message || '删除流表失败');
    }
  }

  return (
    <div className="space-y-6">
      {/* 统计指标 */}
      <section className="grid gap-4 md:grid-cols-3">
        <Card className="p-4">
          <div className="text-sm text-slate-500 font-semibold">Fluss 目录</div>
          <div className="mt-2 text-2xl font-bold text-slate-900">{currentCatalogs.length}</div>
          <div className="mt-1 text-xs text-slate-400 font-semibold">已创建的流仓入口</div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-slate-500 font-semibold">流表数量</div>
          <div className="mt-2 text-2xl font-bold text-slate-900">
            {activeCatalog ? currentTopics.length : '-'}
          </div>
          <div className="mt-1 text-xs text-slate-400 font-semibold">当前目录下的数据流表</div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-slate-500 font-semibold">总物理分片</div>
          <div className="mt-2 text-2xl font-bold text-slate-900">
            {activeCatalog ? totalBuckets : '-'}
          </div>
          <div className="mt-1 text-xs text-slate-400 font-semibold">当前目录下的物理分区数</div>
        </Card>
      </section>

      {/* Fluss Catalog 列表 */}
      <Card className="p-5">
        <div className="mb-5 flex items-center justify-between gap-4">
          <div>
            <div className="label-xs">Fluss 目录</div>
            <p className="mt-1 text-sm font-medium text-slate-500">管理 Fluss Catalog 的物理入口与连接凭证。</p>
          </div>
          <Button onClick={() => setCatalogCreateOpen(true)} variant="primary" className="rounded-lg">
            添加 Fluss Catalog
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
        <FlussCatalogTable
          data={currentCatalogs}
          activeId={activeCatalog?.id}
          onSelect={setActiveCatalog}
          onEdit={setEditingCatalog}
          onDelete={handleDeleteCatalog}
          onCheck={handleCheckCatalog}
          checking={checkCatalog.isPending}
        />
      </Card>

      {/* Fluss Topics (流数据表) 列表 - 联动展示 */}
      {activeCatalog ? (
        <Card className="p-5">
          <div className="mb-5 flex items-center justify-between gap-4">
            <div>
              <div className="label-xs">流表</div>
              <div className="mt-1 flex items-center gap-2">
                <span className="text-base font-bold text-slate-900">流表管理</span>
                <Badge tone="info">{activeCatalog.catalogName}</Badge>
              </div>
              <p className="mt-1 text-sm font-medium text-slate-500">在当前流仓目录下管理命名空间、流表主题与物理分片。</p>
            </div>
            <Button
              onClick={() => {
                if (activeCatalog.id) {
                  setTopicCreateForm(emptyTopicForm(Number(activeCatalog.id)));
                  setTopicCreateOpen(true);
                }
              }}
              variant="primary"
              className="rounded-lg flex items-center gap-1.5"
            >
              <Plus className="h-4 w-4" />
              创建流表 Topic
            </Button>
          </div>
          <FlussTopicTable data={currentTopics} onEdit={setEditingTopic} onDelete={handleDeleteTopic} />
        </Card>
      ) : (
        <Card className="p-8 text-center text-slate-400 font-medium">
          请先在上方添加或选择一个 Fluss Catalog，以管理其下属的流数据表。
        </Card>
      )}

      {/* Catalog 创建模态框 */}
      <Modal
        onOpenChange={setCatalogCreateOpen}
        open={catalogCreateOpen}
        submitLabel="添加 Catalog"
        title="添加 Fluss Catalog"
        onSubmit={handleCreateCatalog}
        disabled={savingCatalog}
      >
        <div className="grid gap-4 md:grid-cols-2">
          <Field
            label="Catalog 名称"
            placeholder="fluss_prod"
            value={catalogCreateForm.catalogName}
            onChange={(e) => setCatalogCreateForm({ ...catalogCreateForm, catalogName: e.target.value })}
          />
          <Field
            label="默认数据库"
            placeholder="default"
            value={catalogCreateForm.defaultDatabase}
            onChange={(e) => setCatalogCreateForm({ ...catalogCreateForm, defaultDatabase: e.target.value })}
          />
          <div className="md:col-span-2">
            <Field
              label="Bootstrap Servers"
              placeholder="localhost:9092"
              value={catalogCreateForm.bootstrapServers}
              onChange={(e) => setCatalogCreateForm({ ...catalogCreateForm, bootstrapServers: e.target.value })}
            />
          </div>
          <div className="md:col-span-2">
            <Field
              label="描述"
              placeholder="主要用于存放实时电商事件的用户点击数据流仓"
              value={catalogCreateForm.description || ''}
              onChange={(e) => setCatalogCreateForm({ ...catalogCreateForm, description: e.target.value })}
            />
          </div>
        </div>
      </Modal>

      {/* Catalog 编辑模态框 */}
      <Modal
        onOpenChange={(open) => !open && setEditingCatalog(null)}
        open={Boolean(editingCatalog)}
        submitLabel="保存修改"
        title={`编辑 Catalog · ${editingCatalog?.catalogName ?? ''}`}
        onSubmit={handleUpdateCatalog}
        disabled={savingCatalog}
      >
        <div className="grid gap-4 md:grid-cols-2">
          <Field
            label="Catalog 名称"
            value={catalogEditForm.catalogName}
            onChange={(e) => setCatalogEditForm({ ...catalogEditForm, catalogName: e.target.value })}
          />
          <Field
            label="默认数据库"
            value={catalogEditForm.defaultDatabase}
            onChange={(e) => setCatalogEditForm({ ...catalogEditForm, defaultDatabase: e.target.value })}
          />
          <div className="md:col-span-2">
            <Field
              label="Bootstrap Servers"
              value={catalogEditForm.bootstrapServers}
              onChange={(e) => setCatalogEditForm({ ...catalogEditForm, bootstrapServers: e.target.value })}
            />
          </div>
          <div className="md:col-span-2">
            <Field
              label="描述"
              value={catalogEditForm.description || ''}
              onChange={(e) => setCatalogEditForm({ ...catalogEditForm, description: e.target.value })}
            />
          </div>
        </div>
      </Modal>

      {/* Topic 创建模态框 */}
      <Modal
        onOpenChange={setTopicCreateOpen}
        open={topicCreateOpen}
        submitLabel="创建 Topic"
        title="创建 Fluss Topic"
        onSubmit={handleCreateTopic}
        disabled={savingTopic}
      >
        <div className="grid gap-3 md:grid-cols-2">
          <Field
            label="Topic 名称"
            placeholder="ods_user_clicks"
            value={topicCreateForm.topicName}
            onChange={(e) => setTopicCreateForm({ ...topicCreateForm, topicName: e.target.value })}
          />
          <Field
            label="Namespace (命名空间)"
            placeholder="default"
            value={topicCreateForm.namespaceName}
            onChange={(e) => setTopicCreateForm({ ...topicCreateForm, namespaceName: e.target.value })}
          />
          <Field
            label="Bucket 数"
            placeholder="6"
            type="number"
            value={String(topicCreateForm.bucketCount ?? '')}
            onChange={(e) => setTopicCreateForm({ ...topicCreateForm, bucketCount: Number(e.target.value) || 0 })}
          />
          <Field
            label="副本数"
            placeholder="3"
            type="number"
            value={String(topicCreateForm.replicationFactor ?? '')}
            onChange={(e) => setTopicCreateForm({ ...topicCreateForm, replicationFactor: Number(e.target.value) || 0 })}
          />
          <div className="md:col-span-2">
            <Field
              label="描述"
              placeholder="流表描述"
              value={topicCreateForm.description || ''}
              onChange={(e) => setTopicCreateForm({ ...topicCreateForm, description: e.target.value })}
            />
          </div>
        </div>
      </Modal>

      {/* Topic 编辑模态框 */}
      <Modal
        onOpenChange={(open) => !open && setEditingTopic(null)}
        open={Boolean(editingTopic)}
        submitLabel="保存修改"
        title={`编辑 Topic · ${editingTopic?.topicName ?? ''}`}
        onSubmit={handleUpdateTopic}
        disabled={savingTopic}
      >
        <div className="grid gap-3 md:grid-cols-2">
          <Field
            label="Topic 名称"
            value={topicEditForm.topicName}
            onChange={(e) => setTopicEditForm({ ...topicEditForm, topicName: e.target.value })}
          />
          <Field
            label="Namespace"
            value={topicEditForm.namespaceName}
            onChange={(e) => setTopicEditForm({ ...topicEditForm, namespaceName: e.target.value })}
          />
          <Field
            label="Bucket 数"
            type="number"
            value={String(topicEditForm.bucketCount ?? '')}
            onChange={(e) => setTopicEditForm({ ...topicEditForm, bucketCount: Number(e.target.value) || 0 })}
          />
          <Field
            label="副本数"
            type="number"
            value={String(topicEditForm.replicationFactor ?? '')}
            onChange={(e) => setTopicEditForm({ ...topicEditForm, replicationFactor: Number(e.target.value) || 0 })}
          />
          <div className="md:col-span-2">
            <Field
              label="描述"
              value={topicEditForm.description || ''}
              onChange={(e) => setTopicEditForm({ ...topicEditForm, description: e.target.value })}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}

// --- Component 1: Fluss Catalog Table ---
interface FlussCatalogTableProps {
  data: FlussCatalog[];
  activeId?: number;
  onSelect: (catalog: FlussCatalog) => void;
  onEdit: (catalog: FlussCatalog) => void;
  onDelete: (catalog: FlussCatalog) => void;
  onCheck: (catalog: FlussCatalog) => void;
  checking: boolean;
}

function FlussCatalogTable({
  data,
  activeId,
  onSelect,
  onEdit,
  onDelete,
  onCheck,
  checking,
}: FlussCatalogTableProps) {
  const columns = useMemo<ColumnDef<FlussCatalog>[]>(
    () => [
      {
        accessorKey: 'catalogName',
        header: 'Catalog 名称',
        cell: ({ row }) => (
          <button
            onClick={() => onSelect(row.original)}
            className={`font-bold hover:underline text-left text-sm ${
              activeId === row.original.id ? 'text-primary' : 'text-slate-700'
            }`}
          >
            {row.original.catalogName}
          </button>
        ),
      },
      { accessorKey: 'bootstrapServers', header: 'Bootstrap Servers' },
      { accessorKey: 'defaultDatabase', header: '默认数据库' },
      {
        accessorKey: 'status',
        header: '状态',
        cell: ({ row }) => <Badge tone={statusTone(row.original.status)}>{row.original.status ?? 'UNKNOWN'}</Badge>,
      },
      {
        id: 'actions',
        header: '操作',
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            <Button
              onClick={() => onCheck(row.original)}
              disabled={checking}
              className="h-8 rounded-lg flex items-center gap-1.5 hover:bg-slate-100 border-slate-200"
            >
              <Activity className="h-3.5 w-3.5 text-slate-500" />
              连通测试
            </Button>
            <Button
              onClick={() => onEdit(row.original)}
              className="h-8 rounded-lg flex items-center gap-1.5"
            >
              <Pencil className="h-3.5 w-3.5" />
              编辑
            </Button>
            <Button
              onClick={() => onDelete(row.original)}
              className="h-8 rounded-lg text-rose-600 hover:text-rose-700 hover:bg-rose-50 border-rose-100 hover:border-rose-200 flex items-center gap-1.5"
            >
              <Trash2 className="h-3.5 w-3.5" />
              删除
            </Button>
          </div>
        ),
      },
    ],
    [activeId, onSelect, onEdit, onDelete, onCheck, checking],
  );

  return <DataTable columns={columns} data={data} searchPlaceholder="搜索 Catalog 名称..." />;
}

// --- Component 2: Fluss Topic Table ---
interface FlussTopicTableProps {
  data: FlussTopic[];
  onEdit?: (row: FlussTopic) => void;
  onDelete?: (row: FlussTopic) => void;
}

function FlussTopicTable({ data, onEdit, onDelete }: FlussTopicTableProps) {
  const columns = useMemo<ColumnDef<FlussTopic>[]>(
    () => [
      { accessorKey: 'namespaceName', header: '命名空间 (Namespace)' },
      { accessorKey: 'topicName', header: '流表名称 (Topic)' },
      { accessorKey: 'bucketCount', header: '分区数量 (Buckets)' },
      { accessorKey: 'replicationFactor', header: '副本系数 (Replicas)' },
      {
        accessorKey: 'status',
        header: '状态',
        cell: ({ row }) => <Badge tone={statusTone(row.original.status)}>{row.original.status ?? 'UNKNOWN'}</Badge>,
      },
      ...(onEdit || onDelete
        ? [{
            id: 'actions',
            header: '操作',
            cell: ({ row }) => (
              <div className="flex items-center gap-2">
                {onEdit && (
                  <Button
                    onClick={() => onEdit(row.original)}
                    className="h-8 rounded-lg flex items-center gap-1.5"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    编辑
                  </Button>
                )}
                {onDelete && (
                  <Button
                    onClick={() => onDelete(row.original)}
                    className="h-8 rounded-lg text-rose-600 hover:text-rose-700 hover:bg-rose-50 border-rose-100 hover:border-rose-200 flex items-center gap-1.5"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    删除
                  </Button>
                )}
              </div>
            ),
          } satisfies ColumnDef<FlussTopic>]
        : []),
    ],
    [onEdit, onDelete],
  );
  return <DataTable columns={columns} data={data} searchPlaceholder="搜索主题或命名空间" />;
}
