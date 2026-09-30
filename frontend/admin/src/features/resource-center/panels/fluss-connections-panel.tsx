'use client';

import { Tooltip } from '@/components/ui';
import { useCallback, useMemo, useState } from 'react';
import { Activity, Eye, Network, Pencil, RefreshCw, Search, Trash2 } from 'lucide-react';
import {
  type FlussClusterRequest,
  type FlussClusterResponse,
  type FlussTopicRequest,
  type FlussTopicResponse,
  type FlussTopicStatsResponse,
  useCheckFlussCluster,
  useCreateFlussCluster,
  useCreateFlussTopic,
  useDeleteFlussCluster,
  useDeleteFlussTopic,
  useGetFlussTopicStats,
  useListFlussClusters,
  useListFlussTopics,
  useUpdateFlussCluster,
  useUpdateFlussTopic,
} from '@/shared/api';
import { Button, ConfirmModal, Field, Modal, SelectField } from '@/components/ui';
import { TablePagination } from '@/components/data-display/table-shell';
import { ConnectionStatusBadge } from '@/features/resource-center/components/connection-status-badge';
import { ResourceActionButton } from '@/features/resource-center/components/resource-action-button';
import { ResourcePanelSkeleton } from '@/features/resource-center/components/resource-panel-skeleton';
import { useAutoCheckUntestedConnections } from '@/features/resource-center/hooks/use-auto-check-untested-connections';
import {
  connectionStatusLabel,
  emptyFlussClusterForm,
  emptyFlussTopicForm,
  normalizeFlussClusterForm,
  normalizeFlussTopicForm,
} from '@/features/resource-center/lib/resource-center-forms';
import { getErrorMessage } from '@/lib/error-message';
import { cn } from '@/lib/utils';
import { toast } from '@/lib/toast';

export function FlussConnectionsPanel() {
  const [managingCluster, setManagingCluster] = useState<FlussClusterResponse | null>(null);
  const [topicPage, setTopicPage] = useState(1);
  const [topicPageSize, setTopicPageSize] = useState(10);
  const clusters = useListFlussClusters();
  const topics = useListFlussTopics(
    { clusterId: managingCluster?.id, isPager: 1, page: topicPage, size: topicPageSize },
    { query: { enabled: Boolean(managingCluster?.id) } },
  );
  const topicStats = useGetFlussTopicStats(
    { clusterId: managingCluster?.id ?? 0 },
    { query: { enabled: Boolean(managingCluster?.id) } },
  );
  const createCluster = useCreateFlussCluster();
  const updateCluster = useUpdateFlussCluster();
  const deleteCluster = useDeleteFlussCluster();
  const checkCluster = useCheckFlussCluster();
  const createTopic = useCreateFlussTopic();
  const updateTopic = useUpdateFlussTopic();
  const deleteTopic = useDeleteFlussTopic();
  const clusterRows = useMemo(() => clusters.data?.list ?? [], [clusters.data?.list]);
  const topicRows = useMemo(() => topics.data?.list ?? [], [topics.data?.list]);
  const [keyword, setKeyword] = useState('');
  const [clusterPage, setClusterPage] = useState(1);
  const [clusterPageSize, setClusterPageSize] = useState(10);
  const [clusterCreateOpen, setClusterCreateOpen] = useState(false);
  const [editingCluster, setEditingCluster] = useState<FlussClusterResponse | null>(null);
  const [pendingDeleteCluster, setPendingDeleteCluster] = useState<FlussClusterResponse | null>(null);
  const [clusterForm, setClusterForm] = useState<FlussClusterRequest>(emptyFlussClusterForm);
  const [topicCreateOpen, setTopicCreateOpen] = useState(false);
  const [editingTopic, setEditingTopic] = useState<FlussTopicResponse | null>(null);
  const [pendingDeleteTopic, setPendingDeleteTopic] = useState<FlussTopicResponse | null>(null);
  const [topicForm, setTopicForm] = useState<FlussTopicRequest>(emptyFlussTopicForm(0));
  const filteredClusters = useMemo(() => {
    const normalizedKeyword = keyword.trim().toLowerCase();
    if (!normalizedKeyword) return clusterRows;
    return clusterRows.filter((row) =>
      [row.clusterName, row.bootstrapServers, row.defaultDatabase, row.connectionStatus, row.status]
        .join(' ')
        .toLowerCase()
        .includes(normalizedKeyword),
    );
  }, [clusterRows, keyword]);
  const clusterTotal = filteredClusters.length;
  const clusterPageCount = Math.max(1, Math.ceil(clusterTotal / clusterPageSize));
  const currentClusterPage = Math.min(clusterPage, clusterPageCount);
  const paginatedClusters = useMemo(
    () => filteredClusters.slice((currentClusterPage - 1) * clusterPageSize, currentClusterPage * clusterPageSize),
    [clusterPageSize, currentClusterPage, filteredClusters],
  );
  const topicTotal = topics.data?.pagination?.total ?? topicRows.length;
  const topicPageCount = Math.max(1, topics.data?.pagination?.pages ?? Math.ceil(topicTotal / topicPageSize));
  const currentTopicPage = Math.min(topicPage, topicPageCount);
  const saving =
    createCluster.isPending ||
    updateCluster.isPending ||
    deleteCluster.isPending ||
    checkCluster.isPending ||
    createTopic.isPending ||
    updateTopic.isPending ||
    deleteTopic.isPending;
  const initialLoading = !clusters.data && (clusters.isLoading || clusters.isFetching);
  const autoCheckCluster = useCallback(async (cluster: FlussClusterResponse) => {
    if (!cluster.id) return;
    await checkCluster.mutateAsync({ id: cluster.id });
  }, [checkCluster]);
  useAutoCheckUntestedConnections({
    enabled: !initialLoading,
    items: clusterRows,
    onCheck: autoCheckCluster,
    onRefetch: clusters.refetch,
  });

  function openCreateCluster() {
    setClusterForm(emptyFlussClusterForm);
    setClusterCreateOpen(true);
  }

  function openEditCluster(cluster: FlussClusterResponse) {
    setClusterForm({
      bootstrapServers: cluster.bootstrapServers ?? '',
      clusterName: cluster.clusterName ?? '',
      defaultDatabase: cluster.defaultDatabase ?? 'default',
      description: cluster.description ?? '',
      status: cluster.status ?? 'ACTIVE',
    });
    setEditingCluster(cluster);
  }

  function openCreateTopic() {
    if (!managingCluster?.id) return;
    setTopicForm(emptyFlussTopicForm(managingCluster.id));
    setTopicCreateOpen(true);
  }

  function openEditTopic(topic: FlussTopicResponse) {
    setTopicForm({
      bucketCount: topic.bucketCount ?? 1,
      clusterId: topic.clusterId ?? managingCluster?.id ?? 0,
      description: topic.description ?? '',
      namespaceName: topic.namespaceName ?? 'default',
      replicationFactor: topic.replicationFactor ?? 1,
      status: topic.status ?? 'CREATED',
      topicName: topic.topicName ?? '',
    });
    setEditingTopic(topic);
  }

  async function handleCreateCluster() {
    try {
      await createCluster.mutateAsync({ data: normalizeFlussClusterForm(clusterForm) });
      toast.success(`Fluss 集群「${clusterForm.clusterName}」已添加`);
      setClusterCreateOpen(false);
      setClusterForm(emptyFlussClusterForm);
      await clusters.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '添加 Fluss 集群失败'));
    }
  }

  async function handleUpdateCluster() {
    if (!editingCluster?.id) return;
    try {
      await updateCluster.mutateAsync({ id: editingCluster.id, data: normalizeFlussClusterForm(clusterForm) });
      toast.success(`Fluss 集群「${clusterForm.clusterName}」已更新`);
      setEditingCluster(null);
      setClusterForm(emptyFlussClusterForm);
      await clusters.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '更新 Fluss 集群失败'));
    }
  }

  async function handleDeleteCluster() {
    if (!pendingDeleteCluster?.id) return;
    try {
      await deleteCluster.mutateAsync({ id: pendingDeleteCluster.id });
      toast.success(`Fluss 集群「${pendingDeleteCluster.clusterName}」已删除`);
      setPendingDeleteCluster(null);
      if (managingCluster?.id === pendingDeleteCluster.id) {
        setManagingCluster(null);
      }
      await clusters.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '删除 Fluss 集群失败'));
    }
  }

  async function handleCheckCluster(cluster: FlussClusterResponse) {
    if (!cluster.id) return;
    try {
      const ok = await checkCluster.mutateAsync({ id: cluster.id });
      await clusters.refetch();
      if (ok) {
        toast.success(`Fluss 集群「${cluster.clusterName}」连通正常`);
        return;
      }
      toast.error(`Fluss 集群「${cluster.clusterName}」连通失败`);
    } catch (error) {
      await clusters.refetch();
      toast.error(getErrorMessage(error, '检测 Fluss 集群失败'));
    }
  }

  async function handleCreateTopic() {
    try {
      await createTopic.mutateAsync({ data: normalizeFlussTopicForm(topicForm) });
      toast.success(`Fluss Topic「${topicForm.topicName}」已创建`);
      setTopicCreateOpen(false);
      setTopicForm(emptyFlussTopicForm(managingCluster?.id ?? 0));
      await Promise.all([topics.refetch(), topicStats.refetch()]);
    } catch (error) {
      toast.error(getErrorMessage(error, '创建 Fluss Topic 失败'));
    }
  }

  async function handleUpdateTopic() {
    if (!editingTopic?.id) return;
    try {
      await updateTopic.mutateAsync({ id: editingTopic.id, data: normalizeFlussTopicForm(topicForm) });
      toast.success(`Fluss Topic「${topicForm.topicName}」已更新`);
      setEditingTopic(null);
      setTopicForm(emptyFlussTopicForm(managingCluster?.id ?? 0));
      await Promise.all([topics.refetch(), topicStats.refetch()]);
    } catch (error) {
      toast.error(getErrorMessage(error, '更新 Fluss Topic 失败'));
    }
  }

  async function handleDeleteTopic() {
    if (!pendingDeleteTopic?.id) return;
    try {
      await deleteTopic.mutateAsync({ id: pendingDeleteTopic.id });
      toast.success(`Fluss Topic「${pendingDeleteTopic.topicName}」已删除`);
      setPendingDeleteTopic(null);
      if (topicRows.length === 1 && topicPage > 1) {
        setTopicPage(topicPage - 1);
        await topicStats.refetch();
      } else {
        await Promise.all([topics.refetch(), topicStats.refetch()]);
      }
    } catch (error) {
      toast.error(getErrorMessage(error, '删除 Fluss Topic 失败'));
    }
  }

  return (
    initialLoading ? <ResourcePanelSkeleton /> :
    <div className="grid gap-5">
      <div className="min-w-0 space-y-5">
        <div className="border border-border-subtle bg-white">
          <div className="flex flex-col gap-3 border-b border-border-subtle bg-gradient-to-br from-slate-50 to-white px-5 py-5 md:flex-row md:items-start md:justify-between">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Network className="h-5 w-5 text-primary" />
                <h3 className="text-lg font-bold text-foreground">Fluss 集群</h3>
              </div>
              <p className="mt-1 max-w-3xl text-sm font-medium leading-6 text-muted-foreground">
                维护 Fluss 集群连接，进入集群详情后浏览或管理 Topic。
              </p>
            </div>
            <Button size="sm" variant="primary" className="shrink-0" onClick={openCreateCluster}>添加 Fluss 集群</Button>
          </div>
          <div className="border-b border-border-subtle p-4">
            <div className="relative max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={keyword}
                onChange={(event) => {
                  setKeyword(event.target.value);
                  setClusterPage(1);
                }}
                placeholder="搜索 Fluss 集群"
                className="h-9 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-sm placeholder-slate-400 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
              />
            </div>
          </div>
          <div className="overflow-hidden">
            <div className="w-full">
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,0.55fr)_minmax(0,0.45fr)_minmax(0,0.45fr)_11rem] items-center gap-4 border-b border-border-subtle bg-slate-50/70 px-5 py-2 text-xs font-semibold text-slate-500">
                <span>名称</span>
                <span>Bootstrap</span>
                <span>默认库</span>
                <span className="text-right">连接状态</span>
                <span className="text-right">启用状态</span>
                <span className="text-right">操作</span>
              </div>
              {paginatedClusters.length > 0 ? (
                paginatedClusters.map((row) => {
                  const selected = managingCluster?.id === row.id;
                  return (
                    <div
                      key={row.id}
                      onClick={() => {
                        setManagingCluster(row);
                        setTopicPage(1);
                      }}
                      className={cn(
                        'grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,0.55fr)_minmax(0,0.45fr)_minmax(0,0.45fr)_11rem] items-center gap-4 border-b border-border-subtle px-5 py-3 last:border-b-0 text-left text-sm transition-colors',
                        selected ? 'bg-primary/5' : 'hover:bg-slate-50',
                      )}
                    >
                      <span className="min-w-0 break-words font-bold text-slate-900">{row.clusterName}</span>
                      <span className="min-w-0 break-all text-slate-600">{row.bootstrapServers}</span>
                      <span className="min-w-0 break-words text-slate-600">{row.defaultDatabase}</span>
                      <span className="text-right"><ConnectionStatusBadge status={connectionStatusLabel(row.connectionStatus)} /></span>
                      <span className="text-right"><ConnectionStatusBadge status={row.status === 'INACTIVE' ? '停用' : '启用'} /></span>
                      <span className="flex justify-end gap-2">
                        <ResourceActionButton
                          disabled={saving}
                          label="详情"
                          onClick={(event) => {
                            event.stopPropagation();
                            setManagingCluster(row);
                            setTopicPage(1);
                          }}
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </ResourceActionButton>
                        <ResourceActionButton
                          disabled={saving}
                          label="测试连接"
                          onClick={(event) => {
                            event.stopPropagation();
                            void handleCheckCluster(row);
                          }}
                        >
                          <Activity className="h-3.5 w-3.5" />
                        </ResourceActionButton>
                        <ResourceActionButton
                          label="编辑"
                          onClick={(event) => {
                            event.stopPropagation();
                            openEditCluster(row);
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </ResourceActionButton>
                        <ResourceActionButton
                          tone="danger"
                          label="删除"
                          onClick={(event) => {
                            event.stopPropagation();
                            setPendingDeleteCluster(row);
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
                  {clusterRows.length === 0 ? '暂无 Fluss 集群，请添加真实连接。' : '没有匹配的集群'}
                </div>
              )}
            </div>
          </div>
          <TablePagination
            disabled={clusters.isLoading || clusters.isFetching || saving}
            end={Math.min(currentClusterPage * clusterPageSize, clusterTotal)}
            onPageChange={(nextPage) => {
              setClusterPage(nextPage);
            }}
            onPageSizeChange={(size) => {
              setClusterPage(1);
              setClusterPageSize(size);
            }}
            page={currentClusterPage}
            pageCount={clusterPageCount}
            pageSize={clusterPageSize}
            start={clusterTotal === 0 ? 0 : (currentClusterPage - 1) * clusterPageSize + 1}
            total={clusterTotal}
          />
        </div>

      </div>

      <FlussManageModal
        cluster={managingCluster}
        disabled={saving}
        onClose={() => setManagingCluster(null)}
        onCreateTopic={openCreateTopic}
        onDeleteTopic={setPendingDeleteTopic}
        onEditTopic={openEditTopic}
        onPageChange={setTopicPage}
        onPageSizeChange={(size) => {
          setTopicPage(1);
          setTopicPageSize(size);
        }}
        onRefresh={() => void Promise.all([topics.refetch(), topicStats.refetch()])}
        page={currentTopicPage}
        pageCount={topicPageCount}
        pageSize={topicPageSize}
        rows={topicRows}
        stats={topicStats.data}
        topicsFetching={topics.isFetching || topicStats.isFetching}
        topicsLoaded={Boolean(topics.data)}
        total={topicTotal}
      />

      <FlussClusterFormModal disabled={saving} form={clusterForm} onFormChange={setClusterForm} onOpenChange={setClusterCreateOpen} onSubmit={handleCreateCluster} open={clusterCreateOpen} submitLabel="添加" title="添加 Fluss 集群" />
      <FlussClusterFormModal
        disabled={saving}
        form={clusterForm}
        onFormChange={setClusterForm}
        onOpenChange={(open) => {
          if (!open) setEditingCluster(null);
        }}
        onSubmit={handleUpdateCluster}
        open={Boolean(editingCluster)}
        submitLabel="保存"
        title={`编辑 ${editingCluster?.clusterName ?? ''}`}
      />
      <FlussTopicFormModal disabled={saving} form={topicForm} onFormChange={setTopicForm} onOpenChange={setTopicCreateOpen} onSubmit={handleCreateTopic} open={topicCreateOpen} submitLabel="创建" title="创建 Fluss Topic" />
      <FlussTopicFormModal
        disabled={saving}
        form={topicForm}
        onFormChange={setTopicForm}
        onOpenChange={(open) => {
          if (!open) setEditingTopic(null);
        }}
        onSubmit={handleUpdateTopic}
        open={Boolean(editingTopic)}
        submitLabel="保存"
        title={`编辑 ${editingTopic?.topicName ?? ''}`}
      />
      <ConfirmModal confirmLabel="删除" description={`删除后将移除 Fluss 集群「${pendingDeleteCluster?.clusterName ?? ''}」。`} onClose={() => setPendingDeleteCluster(null)} onConfirm={handleDeleteCluster} open={Boolean(pendingDeleteCluster)} title="删除 Fluss 集群" tone="danger" />
      <ConfirmModal confirmLabel="删除" description={`删除后将移除 Fluss Topic「${pendingDeleteTopic?.topicName ?? ''}」。`} onClose={() => setPendingDeleteTopic(null)} onConfirm={handleDeleteTopic} open={Boolean(pendingDeleteTopic)} title="删除 Fluss Topic" tone="danger" />
    </div>
  );
}

function FlussManageModal({
  cluster,
  disabled,
  onClose,
  onCreateTopic,
  onDeleteTopic,
  onEditTopic,
  onPageChange,
  onPageSizeChange,
  onRefresh,
  page,
  pageCount,
  pageSize,
  rows,
  stats,
  topicsFetching,
  topicsLoaded,
  total,
}: {
  cluster: FlussClusterResponse | null;
  disabled?: boolean;
  onClose: () => void;
  onCreateTopic: () => void;
  onDeleteTopic: (topic: FlussTopicResponse) => void;
  onEditTopic: (topic: FlussTopicResponse) => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  onRefresh: () => void;
  page: number;
  pageCount: number;
  pageSize: number;
  rows: FlussTopicResponse[];
  stats?: FlussTopicStatsResponse;
  topicsFetching?: boolean;
  topicsLoaded?: boolean;
  total: number;
}) {
  return (
    <Modal
      bodyClassName="flex min-h-0 flex-col p-0"
      cancelLabel="关闭"
      headerClassName="items-center px-4 py-2.5 sm:px-4"
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      open={Boolean(cluster)}
      showSubmit={false}
      size="fullscreen"
      title={cluster?.clusterName ?? 'Fluss 集群详情'}
      titleExtra={<ConnectionStatusBadge status={connectionStatusLabel(cluster?.connectionStatus)} />}
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex h-10 shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-slate-50 px-4">
          <Tooltip asChild content={cluster?.bootstrapServers}><div className="min-w-0 truncate text-xs font-bold text-slate-500">
            {cluster?.bootstrapServers ?? '-'}
          </div></Tooltip>
          <div className="flex shrink-0 items-center gap-2">
            <FlussInfoBlock label="默认库" value={cluster?.defaultDatabase} />
            <FlussInfoBlock label="Topics" value={String(total)} />
          </div>
        </div>
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border-subtle px-4 py-2.5">
          <div className="text-sm font-bold text-slate-700">Topic</div>
          <div className="flex items-center gap-2">
            <Button size="sm" className="h-8" disabled={disabled || topicsFetching} onClick={onRefresh}>
              <RefreshCw className={`h-3.5 w-3.5 ${topicsFetching ? 'animate-spin' : ''}`} />
              刷新
            </Button>
            <Button size="sm" className="h-8" variant="primary" disabled={disabled || !cluster?.id} onClick={onCreateTopic}>创建 Topic</Button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="grid min-w-0 gap-4 bg-slate-50 p-4">
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              <FlussTopicStat label="Topics" value={String(total)} />
              <FlussTopicStat label="Namespaces" value={String(stats?.namespaceCount ?? 0)} />
              <FlussTopicStat label="Buckets" value={String(stats?.bucketCount ?? 0)} />
              <FlussTopicStat label="Replicas" value={String(stats?.replicaCount ?? 0)} />
            </div>
            <div className="overflow-hidden border border-border-subtle bg-white">
              <div className="overflow-x-auto">
                <div className="min-w-[900px]">
                  <div className="sticky top-0 z-10 grid h-10 grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_7rem_7rem_9rem_7rem] items-center gap-4 border-b border-border-subtle bg-slate-50/70 px-5 text-xs font-semibold text-slate-500">
                    <span>Topic</span>
                    <span>Namespace</span>
                    <span>Bucket</span>
                    <span>副本</span>
                    <span>Topic 状态</span>
                    <span className="text-right">操作</span>
                  </div>
                  {topicsFetching && !topicsLoaded ? (
                    <div className="px-5 py-12 text-center text-sm font-medium text-slate-400">正在读取 Fluss Topic...</div>
                  ) : rows.length > 0 ? (
                    rows.map((topic) => (
                      <div
                        key={topic.id}
                        className="grid cursor-pointer grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_7rem_7rem_9rem_7rem] items-center gap-4 border-b border-border-subtle px-5 py-3 last:border-b-0 text-sm transition hover:bg-slate-50"
                        onClick={() => onEditTopic(topic)}
                      >
                        <span className="min-w-0 break-words font-bold text-slate-900">{topic.topicName}</span>
                        <span className="min-w-0 break-words text-slate-600">{topic.namespaceName}</span>
                        <span className="text-slate-600">{topic.bucketCount}</span>
                        <span className="text-slate-600">{topic.replicationFactor}</span>
                        <span><ConnectionStatusBadge status={connectionStatusLabel(topic.status)} /></span>
                        <span className="flex justify-end gap-2" onClick={(event) => event.stopPropagation()}>
                          <ResourceActionButton label="编辑" onClick={() => onEditTopic(topic)}>
                            <Pencil className="h-3.5 w-3.5" />
                          </ResourceActionButton>
                          <ResourceActionButton tone="danger" label="删除" onClick={() => onDeleteTopic(topic)}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </ResourceActionButton>
                        </span>
                      </div>
                    ))
                  ) : (
                    <div className="px-5 py-12 text-center text-sm font-medium text-slate-400">当前 Fluss 集群暂无 Topic。</div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
        <TablePagination
          disabled={topicsFetching || disabled}
          end={Math.min(page * pageSize, total)}
          onPageChange={onPageChange}
          onPageSizeChange={onPageSizeChange}
          page={page}
          pageCount={pageCount}
          pageSize={pageSize}
          start={total === 0 ? 0 : (page - 1) * pageSize + 1}
          total={total}
        />
      </div>
    </Modal>
  );
}

function FlussInfoBlock({ label, value }: { label: string; value?: string }) {
  return (
    <span className="inline-flex h-6 max-w-[12rem] items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2 text-xs font-bold text-slate-600">
      <span className="shrink-0 text-slate-400">{label}</span>
      <Tooltip asChild content={value}><span className="min-w-0 truncate text-slate-700">
        {value || '-'}
      </span></Tooltip>
    </span>
  );
}

function FlussTopicStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 border border-border-subtle bg-white px-3 py-2">
      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</div>
      <Tooltip asChild content={value}><div className="mt-1 truncate text-sm font-semibold text-slate-800">{value}</div></Tooltip>
    </div>
  );
}

function FlussClusterFormModal({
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
  form: FlussClusterRequest;
  onFormChange: (form: FlussClusterRequest) => void;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  open: boolean;
  submitLabel: string;
  title: string;
}) {
  const canSubmit = Boolean(form.clusterName.trim() && form.bootstrapServers.trim());

  return (
    <Modal disabled={disabled} submitDisabled={disabled || !canSubmit} onOpenChange={onOpenChange} open={open} submitLabel={submitLabel} title={title} onSubmit={onSubmit}>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="集群名称" value={form.clusterName} onChange={(event) => onFormChange({ ...form, clusterName: event.target.value })} placeholder="fluss" required error={open && !form.clusterName.trim() ? '请输入集群名称' : undefined} />
        <Field label="默认库" value={form.defaultDatabase ?? ''} onChange={(event) => onFormChange({ ...form, defaultDatabase: event.target.value })} placeholder="default" required />
        <div className="md:col-span-2">
        <Field label="Bootstrap Servers" value={form.bootstrapServers} onChange={(event) => onFormChange({ ...form, bootstrapServers: event.target.value })} placeholder="host:9123" required error={open && !form.bootstrapServers.trim() ? '请输入 Bootstrap Servers' : undefined} />
        </div>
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
          <Field label="描述" value={form.description ?? ''} onChange={(event) => onFormChange({ ...form, description: event.target.value })} placeholder="Fluss 集群连接资源" />
        </div>
      </div>
    </Modal>
  );
}

function FlussTopicFormModal({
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
  form: FlussTopicRequest;
  onFormChange: (form: FlussTopicRequest) => void;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  open: boolean;
  submitLabel: string;
  title: string;
}) {
  const bucketCount = Number(form.bucketCount);
  const replicationFactor = Number(form.replicationFactor);
  const canSubmit = Boolean(form.topicName.trim() && form.namespaceName?.trim() && bucketCount > 0 && replicationFactor > 0);

  return (
    <Modal disabled={disabled} submitDisabled={disabled || !canSubmit} onOpenChange={onOpenChange} open={open} submitLabel={submitLabel} title={title} onSubmit={onSubmit}>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Topic 名称" value={form.topicName} onChange={(event) => onFormChange({ ...form, topicName: event.target.value })} placeholder="user_events" required error={open && !form.topicName.trim() ? '请输入 Topic 名称' : undefined} />
        <Field label="Namespace" value={form.namespaceName ?? ''} onChange={(event) => onFormChange({ ...form, namespaceName: event.target.value })} placeholder="default" required error={open && !form.namespaceName?.trim() ? '请输入 Namespace' : undefined} />
        <Field label="Bucket 数" type="number" value={form.bucketCount ?? 1} onChange={(event) => onFormChange({ ...form, bucketCount: Number(event.target.value) })} placeholder="12" min={1} required error={open && bucketCount <= 0 ? '请输入大于 0 的 Bucket 数' : undefined} />
        <Field label="副本数" type="number" value={form.replicationFactor ?? 1} onChange={(event) => onFormChange({ ...form, replicationFactor: Number(event.target.value) })} placeholder="1" min={1} required error={open && replicationFactor <= 0 ? '请输入大于 0 的副本数' : undefined} />
        <SelectField
          label="Topic 状态"
          value={form.status}
          onValueChange={(value) => onFormChange({ ...form, status: value })}
          required
          options={[
            { label: '已创建', value: 'CREATED' },
            { label: '启用', value: 'ACTIVE' },
            { label: '停用', value: 'INACTIVE' },
          ]}
        />
        <div className="md:col-span-2">
          <Field label="描述" value={form.description ?? ''} onChange={(event) => onFormChange({ ...form, description: event.target.value })} placeholder="Fluss Topic 资源" />
        </div>
      </div>
    </Modal>
  );
}
