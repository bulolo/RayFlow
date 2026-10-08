'use client';

import { ResourceNameCell } from '@/features/resource-center/components/resource-name-cell';

import { TablePagination } from '@/components/data-display/table-shell';
import { Button, ConfirmModal } from '@/components/ui';
import { ConnectionStatusBadge } from '@/features/resource-center/components/connection-status-badge';
import { ResourceActionButton } from '@/features/resource-center/components/resource-action-button';
import { ResourcePanelSkeleton } from '@/features/resource-center/components/resource-panel-skeleton';
import { useAutoCheckUntestedConnections } from '@/features/resource-center/hooks/use-auto-check-untested-connections';
import {
  connectionStatusLabel,
  emptyKafkaClusterForm,
  emptyKafkaTopicForm,
  normalizeKafkaClusterForm,
  normalizeKafkaTopicForm,
} from '@/features/resource-center/lib/resource-center-forms';
import { getErrorMessage } from '@/lib/error-message';
import { cn } from '@/lib/utils';
import {
  type KafkaClusterRequest,
  type KafkaClusterResponse,
  type KafkaTopicResponse,
  useCheckKafkaCluster,
  useCreateKafkaCluster,
  useCreateKafkaTopic,
  useDeleteKafkaCluster,
  useDeleteKafkaTopic,
  useListKafkaBrokers,
  useListKafkaClusters,
  useListKafkaConsumers,
  useListKafkaTopics,
  useUpdateKafkaCluster,
  useUpdateKafkaTopicConfigs,
} from '@/shared/api';
import { Activity, Eye, Pencil, RadioTower, Search, Trash2 } from 'lucide-react';
import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import { toast } from '@/lib/toast';

import { KafkaManageModal } from '@/features/resource-center/components/kafka-manage-modal';
import {
  KafkaClusterFormModal,
  KafkaTopicFormModal,
} from '@/features/resource-center/components/kafka-resource-forms';
import { KafkaManageTab, KafkaTopicForm } from '@/features/resource-center/types/kafka-resources';

export function KafkaConnectionsPanel() {
  const clusters = useListKafkaClusters();
  const createCluster = useCreateKafkaCluster();
  const updateCluster = useUpdateKafkaCluster();
  const deleteCluster = useDeleteKafkaCluster();
  const checkCluster = useCheckKafkaCluster();
  const createTopic = useCreateKafkaTopic();
  const deleteTopic = useDeleteKafkaTopic();
  const updateTopicConfigs = useUpdateKafkaTopicConfigs();
  const clusterRows = useMemo(() => clusters.data?.list ?? [], [clusters.data?.list]);
  const [keyword, setKeyword] = useState('');
  const [clusterPage, setClusterPage] = useState(1);
  const [clusterPageSize, setClusterPageSize] = useState(10);
  const [topicPage, setTopicPage] = useState(1);
  const [topicPageSize, setTopicPageSize] = useState(20);
  const [consumerPage, setConsumerPage] = useState(1);
  const [consumerPageSize, setConsumerPageSize] = useState(10);
  const [topicKeyword, setTopicKeyword] = useState('');
  const [consumerKeyword, setConsumerKeyword] = useState('');
  const deferredTopicKeyword = useDeferredValue(topicKeyword);
  const deferredConsumerKeyword = useDeferredValue(consumerKeyword);
  const [topicCleanupPolicyFilter, setTopicCleanupPolicyFilter] = useState('all');
  const [kafkaManageTab, setKafkaManageTab] = useState<KafkaManageTab>('brokers');
  const [managingCluster, setManagingCluster] = useState<KafkaClusterResponse | null>(null);
  const [clusterCreateOpen, setClusterCreateOpen] = useState(false);
  const [editingCluster, setEditingCluster] = useState<KafkaClusterResponse | null>(null);
  const [pendingDeleteCluster, setPendingDeleteCluster] = useState<KafkaClusterResponse | null>(null);
  const [clusterForm, setClusterForm] = useState<KafkaClusterRequest>(emptyKafkaClusterForm);
  const [topicCreateOpen, setTopicCreateOpen] = useState(false);
  const [viewingTopic, setViewingTopic] = useState<KafkaTopicResponse | null>(null);
  const [pendingDeleteTopic, setPendingDeleteTopic] = useState<KafkaTopicResponse | null>(null);
  const [topicForm, setTopicForm] = useState<KafkaTopicForm>(emptyKafkaTopicForm(0));

  const filteredClusters = useMemo(() => {
    const normalizedKeyword = keyword.trim().toLowerCase();
    if (!normalizedKeyword) return clusterRows;
    return clusterRows.filter((row) =>
      [
        row.clusterName,
        row.description,
        row.bootstrapServers,
        row.securityProtocol,
        row.saslMechanism,
        row.connectionStatus,
        row.status,
      ]
        .join(' ')
        .toLowerCase()
        .includes(normalizedKeyword),
    );
  }, [clusterRows, keyword]);
  const clusterTotal = filteredClusters.length;
  const clusterPageCount = Math.max(1, Math.ceil(clusterTotal / clusterPageSize));
  const currentClusterPage = Math.min(clusterPage, clusterPageCount);
  const paginatedClusters = useMemo(
    () =>
      filteredClusters.slice(
        (currentClusterPage - 1) * clusterPageSize,
        currentClusterPage * clusterPageSize,
      ),
    [clusterPageSize, currentClusterPage, filteredClusters],
  );
  const topics = useListKafkaTopics(
    {
      clusterId: managingCluster?.id ?? 0,
      isPager: 1,
      page: topicPage,
      size: topicPageSize,
      keyword: deferredTopicKeyword.trim() || undefined,
      cleanupPolicy: topicCleanupPolicyFilter === 'all' ? undefined : topicCleanupPolicyFilter,
    },
    { query: { enabled: Boolean(managingCluster?.id) && kafkaManageTab === 'topics' } },
  );
  const brokers = useListKafkaBrokers(
    { clusterId: managingCluster?.id ?? 0 },
    { query: { enabled: Boolean(managingCluster?.id) && kafkaManageTab === 'brokers' } },
  );
  const consumers = useListKafkaConsumers(
    {
      clusterId: managingCluster?.id ?? 0,
      isPager: 1,
      page: consumerPage,
      size: consumerPageSize,
      keyword: deferredConsumerKeyword.trim() || undefined,
    },
    { query: { enabled: Boolean(managingCluster?.id) && kafkaManageTab === 'consumers' } },
  );
  const brokerRows = useMemo(() => brokers.data?.list ?? [], [brokers.data?.list]);
  const topicRows = useMemo(() => topics.data?.list ?? [], [topics.data?.list]);
  const consumerRows = useMemo(() => consumers.data?.list ?? [], [consumers.data?.list]);
  const currentViewingTopic = useMemo(() => {
    if (!viewingTopic) return null;
    if (!topics.data) return viewingTopic;
    return topicRows.find((topic) => topic.topicName === viewingTopic.topicName) ?? null;
  }, [topicRows, topics.data, viewingTopic]);
  const topicCleanupPolicyOptions = useMemo(
    () =>
      Array.from(
        new Set([
          'delete',
          'compact',
          'compact,delete',
          ...topicRows.map((topic) => topic.cleanupPolicy).filter((value): value is string => Boolean(value)),
        ]),
      ).sort(),
    [topicRows],
  );
  const topicSummary = useMemo(
    () => ({
      allTotal: topics.data?.pagination?.total ?? topicRows.length,
      filteredTotal: topicRows.length,
      internalTotal: topicRows.filter((topic) => topic.internal).length,
      partitionTotal: topicRows.reduce((total, topic) => total + (topic.partitionCount ?? 0), 0),
      segmentSizeBytes: topicRows.reduce((total, topic) => total + (topic.segmentSizeBytes ?? 0), 0),
      messageTotal: topicRows.reduce((total, topic) => total + (topic.messageCount ?? 0), 0),
    }),
    [topicRows, topics.data?.pagination?.total],
  );
  const topicTotal = topics.data?.pagination?.total ?? topicRows.length;
  const topicPageCount = Math.max(1, topics.data?.pagination?.pages ?? Math.ceil(topicTotal / topicPageSize));
  const currentTopicPage = Math.min(topicPage, topicPageCount);
  const consumerSummary = useMemo(
    () => ({
      allTotal: consumers.data?.pagination?.total ?? consumerRows.length,
      filteredTotal: consumerRows.length,
      activeTotal: consumerRows.filter((consumer) => (consumer.state ?? '').toUpperCase() === 'STABLE')
        .length,
      memberTotal: consumerRows.reduce((total, consumer) => total + (consumer.memberCount ?? 0), 0),
      lagTotal: consumerRows.reduce((total, consumer) => total + (consumer.consumerLag ?? 0), 0),
    }),
    [consumerRows, consumers.data?.pagination?.total],
  );
  const consumerTotal = consumers.data?.pagination?.total ?? consumerRows.length;
  const consumerPageCount = Math.max(
    1,
    consumers.data?.pagination?.pages ?? Math.ceil(consumerTotal / consumerPageSize),
  );
  const currentConsumerPage = Math.min(consumerPage, consumerPageCount);
  const saving =
    createCluster.isPending ||
    updateCluster.isPending ||
    deleteCluster.isPending ||
    checkCluster.isPending ||
    createTopic.isPending ||
    deleteTopic.isPending;
  const initialLoading = !clusters.data && (clusters.isLoading || clusters.isFetching);
  const activeConnectionCount = clusterRows.filter((row) => row.connectionStatus === 'ACTIVE').length;
  const unavailableConnectionCount = clusterRows.filter(
    (row) => row.connectionStatus === 'UNREACHABLE',
  ).length;
  const autoCheckCluster = useCallback(
    async (cluster: KafkaClusterResponse) => {
      if (!cluster.id) return;
      await checkCluster.mutateAsync({ id: cluster.id });
    },
    [checkCluster],
  );
  useAutoCheckUntestedConnections({
    enabled: !initialLoading,
    items: clusterRows,
    onCheck: autoCheckCluster,
    onRefetch: clusters.refetch,
  });

  function openCreateCluster() {
    setClusterForm(emptyKafkaClusterForm);
    setClusterCreateOpen(true);
  }

  function openEditCluster(cluster: KafkaClusterResponse) {
    setClusterForm({
      bootstrapServers: cluster.bootstrapServers ?? '',
      clusterName: cluster.clusterName ?? '',
      description: cluster.description ?? '',
      password: '',
      saslMechanism: cluster.saslMechanism ?? 'PLAIN',
      securityProtocol: cluster.securityProtocol ?? 'PLAINTEXT',
      status: cluster.status ?? 'ACTIVE',
      username: cluster.username ?? '',
    });
    setEditingCluster(cluster);
  }

  function openCreateTopic() {
    if (!managingCluster?.id) return;
    setTopicForm(emptyKafkaTopicForm(managingCluster.id));
    setTopicCreateOpen(true);
  }

  async function handleCreateCluster() {
    try {
      await createCluster.mutateAsync({ data: normalizeKafkaClusterForm(clusterForm) });
      toast.success(`Kafka 集群「${clusterForm.clusterName}」已添加`);
      setClusterCreateOpen(false);
      setClusterForm(emptyKafkaClusterForm);
      await clusters.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '添加 Kafka 集群失败'));
    }
  }

  async function handleUpdateCluster() {
    if (!editingCluster?.id) return;
    try {
      await updateCluster.mutateAsync({
        id: editingCluster.id,
        data: normalizeKafkaClusterForm(clusterForm),
      });
      toast.success(`Kafka 集群「${clusterForm.clusterName}」已更新`);
      setEditingCluster(null);
      setClusterForm(emptyKafkaClusterForm);
      await clusters.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '更新 Kafka 集群失败'));
    }
  }

  async function handleDeleteCluster() {
    if (!pendingDeleteCluster?.id) return;
    try {
      await deleteCluster.mutateAsync({ id: pendingDeleteCluster.id });
      toast.success(`Kafka 集群「${pendingDeleteCluster.clusterName}」已删除`);
      if (managingCluster?.id === pendingDeleteCluster.id) {
        setManagingCluster(null);
        setViewingTopic(null);
      }
      setPendingDeleteCluster(null);
      await clusters.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '删除 Kafka 集群失败'));
    }
  }

  async function handleCheckCluster(cluster: KafkaClusterResponse) {
    if (!cluster.id) return;
    try {
      const ok = await checkCluster.mutateAsync({ id: cluster.id });
      await clusters.refetch();
      if (ok) {
        toast.success(`Kafka 集群「${cluster.clusterName}」连通正常`);
        return;
      }
      toast.error(`Kafka 集群「${cluster.clusterName}」连通失败`);
    } catch (error) {
      await clusters.refetch();
      toast.error(getErrorMessage(error, '检测 Kafka 集群失败'));
    }
  }

  async function handleCreateTopic() {
    try {
      await createTopic.mutateAsync({ data: normalizeKafkaTopicForm(topicForm) });
      toast.success(`Kafka Topic「${topicForm.topicName}」已创建`);
      setTopicCreateOpen(false);
      setTopicForm(emptyKafkaTopicForm(managingCluster?.id ?? 0));
      await topics.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '创建 Kafka Topic 失败'));
    }
  }

  async function handleDeleteTopic() {
    if (!managingCluster?.id || !pendingDeleteTopic?.topicName) return;
    try {
      await deleteTopic.mutateAsync({
        topicName: pendingDeleteTopic.topicName,
        params: { clusterId: managingCluster.id },
      });
      toast.success(`Kafka Topic「${pendingDeleteTopic.topicName}」已删除`);
      if (viewingTopic?.topicName === pendingDeleteTopic.topicName) {
        setViewingTopic(null);
      }
      setPendingDeleteTopic(null);
      await topics.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '删除 Kafka Topic 失败'));
    }
  }

  async function handleUpdateTopicConfigs(topic: KafkaTopicResponse, configs: Record<string, string>) {
    if (!managingCluster?.id || !topic.topicName) return;
    await updateTopicConfigs.mutateAsync({
      topicName: topic.topicName,
      data: { configs },
      params: { clusterId: managingCluster.id },
    });
    toast.success(`Kafka Topic「${topic.topicName}」配置已更新`);
    const refreshed = await topics.refetch();
    const latest = refreshed.data?.list?.find((row) => row.topicName === topic.topicName);
    if (latest) setViewingTopic(latest);
  }

  return initialLoading ? (
    <ResourcePanelSkeleton />
  ) : (
    <div className="grid gap-5">
      <div className="overflow-hidden border border-border-subtle bg-white">
        <div className="flex flex-col gap-3 border-b border-border-subtle bg-gradient-to-br from-slate-50 to-white px-5 py-5 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <RadioTower className="h-5 w-5 text-primary" />
              <h3 className="text-lg font-bold text-foreground">Kafka 集群</h3>
            </div>
            <p className="mt-1 max-w-3xl text-sm font-medium leading-6 text-muted-foreground">
              管理 Kafka 集群连接，进入连接详情后查看 Brokers 并管理 Topic。
            </p>
          </div>
          <Button size="sm" variant="primary" className="shrink-0" onClick={openCreateCluster}>
            添加 Kafka 集群
          </Button>
        </div>
        <div className="flex flex-col gap-3 border-b border-border-subtle p-4 md:flex-row md:items-center md:justify-between">
          <div className="relative max-w-sm flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={keyword}
              onChange={(event) => {
                setKeyword(event.target.value);
                setClusterPage(1);
              }}
              placeholder="搜索 Kafka 集群"
              className="h-9 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-sm placeholder-slate-400 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-400">
              {activeConnectionCount} 可用 · {unavailableConnectionCount} 异常
            </span>
          </div>
        </div>
        <div className="overflow-hidden">
          <div className="w-full">
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)_minmax(0,0.55fr)_minmax(0,0.45fr)_minmax(0,0.45fr)_11rem] items-center gap-4 border-b border-border-subtle bg-slate-50/70 px-5 py-2 text-xs font-semibold text-slate-500">
              <span>名称</span>
              <span>Bootstrap</span>
              <span>安全协议</span>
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
                    className={cn(
                      'grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)_minmax(0,0.55fr)_minmax(0,0.45fr)_minmax(0,0.45fr)_11rem] items-center gap-4 border-b border-border-subtle px-5 py-3 last:border-b-0 text-left text-sm transition-colors',
                      selected ? 'bg-primary/5' : 'hover:bg-slate-50',
                    )}
                    onClick={() => {
                      setManagingCluster(row);
                      setViewingTopic(null);
                      setTopicPage(1);
                      setConsumerPage(1);
                      setTopicKeyword('');
                      setConsumerKeyword('');
                      setTopicCleanupPolicyFilter('all');
                      setKafkaManageTab('brokers');
                    }}
                  >
                    <ResourceNameCell name={row.clusterName} description={row.description} />
                    <span className="min-w-0 break-all text-slate-600">{row.bootstrapServers}</span>
                    <span className="min-w-0 break-words text-slate-600">{row.securityProtocol}</span>
                    <span className="text-right">
                      <ConnectionStatusBadge status={connectionStatusLabel(row.connectionStatus)} />
                    </span>
                    <span className="text-right">
                      <ConnectionStatusBadge status={row.status === 'INACTIVE' ? '停用' : '启用'} />
                    </span>
                    <span className="flex justify-end gap-2">
                      <ResourceActionButton
                        disabled={saving}
                        label="详情"
                        onClick={(event) => {
                          event.stopPropagation();
                          setManagingCluster(row);
                          setViewingTopic(null);
                          setTopicPage(1);
                          setConsumerPage(1);
                          setTopicKeyword('');
                          setConsumerKeyword('');
                          setTopicCleanupPolicyFilter('all');
                          setKafkaManageTab('brokers');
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
                {clusterRows.length === 0 ? '暂无 Kafka 集群，请添加真实连接。' : '没有匹配的集群'}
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

      <KafkaManageModal
        cluster={managingCluster}
        disabled={saving}
        onClose={() => {
          setManagingCluster(null);
          setViewingTopic(null);
        }}
        onCloseTopicDetail={() => setViewingTopic(null)}
        onCreateTopic={openCreateTopic}
        onDeleteTopic={setPendingDeleteTopic}
        onUpdateTopicConfigs={handleUpdateTopicConfigs}
        updatingTopicConfigs={updateTopicConfigs.isPending}
        onViewTopic={(topic) => {
          setViewingTopic((current) => (current?.topicName === topic.topicName ? null : topic));
        }}
        activeTab={kafkaManageTab}
        brokerRows={brokerRows}
        brokersFetching={brokers.isFetching}
        brokersLoaded={Boolean(brokers.data)}
        consumerRows={consumerRows}
        consumerSummary={consumerSummary}
        consumersFetching={consumers.isFetching}
        consumersLoaded={Boolean(consumers.data)}
        consumerPage={currentConsumerPage}
        consumerPageCount={consumerPageCount}
        consumerPageSize={consumerPageSize}
        consumerTotal={consumerTotal}
        onPageChange={setTopicPage}
        onPageSizeChange={(size) => {
          setTopicPage(1);
          setTopicPageSize(size);
        }}
        onConsumerPageChange={setConsumerPage}
        onConsumerPageSizeChange={(size) => {
          setConsumerPage(1);
          setConsumerPageSize(size);
        }}
        onRefresh={() => {
          if (kafkaManageTab === 'brokers') void brokers.refetch();
          if (kafkaManageTab === 'topics') void topics.refetch();
          if (kafkaManageTab === 'consumers') void consumers.refetch();
        }}
        onTabChange={setKafkaManageTab}
        viewingTopic={currentViewingTopic}
        page={currentTopicPage}
        pageCount={topicPageCount}
        pageSize={topicPageSize}
        rows={topicRows}
        topicSummary={topicSummary}
        cleanupPolicyFilter={topicCleanupPolicyFilter}
        cleanupPolicyOptions={topicCleanupPolicyOptions}
        consumerKeyword={consumerKeyword}
        keyword={topicKeyword}
        onCleanupPolicyFilterChange={(value) => {
          setTopicCleanupPolicyFilter(value);
          setTopicPage(1);
        }}
        onKeywordChange={(value) => {
          setTopicKeyword(value);
          setTopicPage(1);
        }}
        onConsumerKeywordChange={(value) => {
          setConsumerKeyword(value);
          setConsumerPage(1);
        }}
        topicsFetching={topics.isFetching}
        topicsLoaded={Boolean(topics.data)}
        total={topicTotal}
      />

      <KafkaClusterFormModal
        disabled={saving}
        form={clusterForm}
        onFormChange={setClusterForm}
        onOpenChange={setClusterCreateOpen}
        onSubmit={handleCreateCluster}
        open={clusterCreateOpen}
        submitLabel="添加"
        title="添加 Kafka 集群"
      />
      <KafkaClusterFormModal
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
      <KafkaTopicFormModal
        disabled={saving}
        form={topicForm}
        onFormChange={setTopicForm}
        onOpenChange={setTopicCreateOpen}
        onSubmit={handleCreateTopic}
        open={topicCreateOpen}
        submitLabel="创建"
        title="创建 Kafka Topic"
      />
      <ConfirmModal
        confirmLabel="删除"
        description={`删除后将移除 Kafka 集群「${pendingDeleteCluster?.clusterName ?? ''}」连接配置。`}
        onClose={() => setPendingDeleteCluster(null)}
        onConfirm={handleDeleteCluster}
        open={Boolean(pendingDeleteCluster)}
        title="删除 Kafka 集群"
        tone="danger"
      />
      <ConfirmModal
        confirmLabel="删除"
        description={`删除后将从 Kafka 集群删除 Topic「${pendingDeleteTopic?.topicName ?? ''}」。`}
        onClose={() => setPendingDeleteTopic(null)}
        onConfirm={handleDeleteTopic}
        open={Boolean(pendingDeleteTopic)}
        title="删除 Kafka Topic"
        tone="danger"
      />
    </div>
  );
}
