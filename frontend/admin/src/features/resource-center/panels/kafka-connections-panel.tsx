'use client';

import { type ReactNode, useCallback, useMemo, useState } from 'react';
import { Activity, Eye, Pencil, RadioTower, RefreshCw, Search, Trash2, X } from 'lucide-react';
import {
  type KafkaBrokerResponse,
  type KafkaClusterRequest,
  type KafkaClusterResponse,
  type KafkaConsumerGroupResponse,
  type KafkaTopicRequest,
  type KafkaTopicResponse,
  useCheckKafkaCluster,
  useCreateKafkaCluster,
  useCreateKafkaTopic,
  useDeleteKafkaCluster,
  useDeleteKafkaTopic,
  useListKafkaConsumers,
  useListKafkaBrokers,
  useListKafkaClusters,
  useListKafkaTopics,
  useUpdateKafkaCluster,
} from '@/shared/api';
import { Button, ConfirmModal, Field, Modal, SelectField, Textarea } from '@/components/ui';
import { ColumnFilterHeader } from '@/components/data-display/table-column-controls';
import { TablePagination } from '@/components/data-display/table-shell';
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
  validateJsonObject,
} from '@/features/resource-center/lib/resource-center-forms';
import { getErrorMessage } from '@/lib/error-message';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';

type KafkaTopicForm = KafkaTopicRequest & { configsJson: string };
type KafkaManageTab = 'brokers' | 'topics' | 'consumers';
type KafkaTopicDetailTab = 'overview' | 'partitions' | 'configs';

export function KafkaConnectionsPanel() {
  const clusters = useListKafkaClusters(undefined, { query: { refetchOnMount: 'always' } });
  const createCluster = useCreateKafkaCluster();
  const updateCluster = useUpdateKafkaCluster();
  const deleteCluster = useDeleteKafkaCluster();
  const checkCluster = useCheckKafkaCluster();
  const createTopic = useCreateKafkaTopic();
  const deleteTopic = useDeleteKafkaTopic();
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
      [row.clusterName, row.bootstrapServers, row.securityProtocol, row.saslMechanism, row.connectionStatus, row.status]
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
  const topics = useListKafkaTopics(
    { clusterId: managingCluster?.id ?? 0 },
    { query: { enabled: Boolean(managingCluster?.id) && kafkaManageTab === 'topics', refetchOnMount: 'always' } },
  );
  const brokers = useListKafkaBrokers(
    { clusterId: managingCluster?.id ?? 0 },
    { query: { enabled: Boolean(managingCluster?.id) && kafkaManageTab === 'brokers', refetchOnMount: 'always' } },
  );
  const consumers = useListKafkaConsumers(
    { clusterId: managingCluster?.id ?? 0 },
    { query: { enabled: Boolean(managingCluster?.id) && kafkaManageTab === 'consumers', refetchOnMount: 'always' } },
  );
  const brokerRows = useMemo(() => brokers.data?.list ?? [], [brokers.data?.list]);
  const topicRows = useMemo(() => topics.data?.list ?? [], [topics.data?.list]);
  const consumerRows = useMemo(() => consumers.data?.list ?? [], [consumers.data?.list]);
  const currentViewingTopic = useMemo(
    () => {
      if (!viewingTopic) return null;
      if (!topics.data) return viewingTopic;
      return topicRows.find((topic) => topic.topicName === viewingTopic.topicName) ?? null;
    },
    [topicRows, topics.data, viewingTopic],
  );
  const topicCleanupPolicyOptions = useMemo(() => Array.from(new Set(topicRows.map((topic) => topic.cleanupPolicy).filter((value): value is string => Boolean(value)))).sort(), [topicRows]);
  const filteredTopicRows = useMemo(() => {
    const normalizedKeyword = topicKeyword.trim().toLowerCase();
    return topicRows.filter((topic) => {
      const matchesKeyword = !normalizedKeyword || [
        topic.topicName,
        topic.cleanupPolicy,
        topic.retentionMs,
        topic.partitionCount,
        topic.replicationFactor,
        topic.outOfSyncReplicaCount,
        topic.segmentSizeBytes,
        topic.messageCount,
      ]
        .join(' ')
        .toLowerCase()
        .includes(normalizedKeyword);
      const matchesCleanupPolicy = topicCleanupPolicyFilter === 'all' || topic.cleanupPolicy === topicCleanupPolicyFilter;
      return matchesKeyword && matchesCleanupPolicy;
    });
  }, [topicCleanupPolicyFilter, topicKeyword, topicRows]);
  const topicSummary = useMemo(() => ({
    allTotal: topicRows.length,
    filteredTotal: filteredTopicRows.length,
    internalTotal: filteredTopicRows.filter((topic) => topic.internal).length,
    partitionTotal: filteredTopicRows.reduce((total, topic) => total + (topic.partitionCount ?? 0), 0),
    segmentSizeBytes: filteredTopicRows.reduce((total, topic) => total + (topic.segmentSizeBytes ?? 0), 0),
    messageTotal: filteredTopicRows.reduce((total, topic) => total + (topic.messageCount ?? 0), 0),
  }), [filteredTopicRows, topicRows.length]);
  const topicTotal = filteredTopicRows.length;
  const topicPageCount = Math.max(1, Math.ceil(topicTotal / topicPageSize));
  const currentTopicPage = Math.min(topicPage, topicPageCount);
  const paginatedTopics = useMemo(
    () => filteredTopicRows.slice((currentTopicPage - 1) * topicPageSize, currentTopicPage * topicPageSize),
    [currentTopicPage, filteredTopicRows, topicPageSize],
  );
  const filteredConsumerRows = useMemo(() => {
    const normalizedKeyword = consumerKeyword.trim().toLowerCase();
    if (!normalizedKeyword) return consumerRows;
    return consumerRows.filter((consumer) =>
      [consumer.groupId, consumer.state, consumer.memberCount, consumer.topicCount, consumer.consumerLag, consumer.coordinatorId]
        .join(' ')
        .toLowerCase()
        .includes(normalizedKeyword),
    );
  }, [consumerKeyword, consumerRows]);
  const consumerSummary = useMemo(() => ({
    allTotal: consumerRows.length,
    filteredTotal: filteredConsumerRows.length,
    activeTotal: filteredConsumerRows.filter((consumer) => (consumer.state ?? '').toUpperCase() === 'STABLE').length,
    memberTotal: filteredConsumerRows.reduce((total, consumer) => total + (consumer.memberCount ?? 0), 0),
    lagTotal: filteredConsumerRows.reduce((total, consumer) => total + (consumer.consumerLag ?? 0), 0),
  }), [consumerRows.length, filteredConsumerRows]);
  const consumerTotal = filteredConsumerRows.length;
  const consumerPageCount = Math.max(1, Math.ceil(consumerTotal / consumerPageSize));
  const currentConsumerPage = Math.min(consumerPage, consumerPageCount);
  const paginatedConsumers = useMemo(
    () => filteredConsumerRows.slice((currentConsumerPage - 1) * consumerPageSize, currentConsumerPage * consumerPageSize),
    [consumerPageSize, currentConsumerPage, filteredConsumerRows],
  );
  const saving =
    createCluster.isPending ||
    updateCluster.isPending ||
    deleteCluster.isPending ||
    checkCluster.isPending ||
    createTopic.isPending ||
    deleteTopic.isPending;
  const initialLoading = !clusters.data && (clusters.isLoading || clusters.isFetching);
  const activeConnectionCount = clusterRows.filter((row) => row.connectionStatus === 'ACTIVE').length;
  const unavailableConnectionCount = clusterRows.filter((row) => row.connectionStatus === 'UNREACHABLE').length;
  const autoCheckCluster = useCallback(async (cluster: KafkaClusterResponse) => {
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
      await updateCluster.mutateAsync({ id: editingCluster.id, data: normalizeKafkaClusterForm(clusterForm) });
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
      await deleteTopic.mutateAsync({ topicName: pendingDeleteTopic.topicName, params: { clusterId: managingCluster.id } });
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

  return (
    initialLoading ? <ResourcePanelSkeleton /> :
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
          <Button size="sm" variant="primary" className="shrink-0" onClick={openCreateCluster}>添加 Kafka 集群</Button>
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
            <span className="text-xs font-semibold text-slate-400">{activeConnectionCount} 可用 · {unavailableConnectionCount} 异常</span>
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
                    <span className="min-w-0 break-words font-bold text-slate-900">{row.clusterName}</span>
                    <span className="min-w-0 break-all text-slate-600">{row.bootstrapServers}</span>
                    <span className="min-w-0 break-words text-slate-600">{row.securityProtocol}</span>
                    <span className="text-right"><ConnectionStatusBadge status={connectionStatusLabel(row.connectionStatus)} /></span>
                    <span className="text-right"><ConnectionStatusBadge status={row.status === 'INACTIVE' ? '停用' : '启用'} /></span>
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
        onViewTopic={(topic) => {
          setViewingTopic((current) => current?.topicName === topic.topicName ? null : topic);
        }}
        activeTab={kafkaManageTab}
        brokerRows={brokerRows}
        brokersFetching={brokers.isFetching}
        brokersLoaded={Boolean(brokers.data)}
        consumerRows={paginatedConsumers}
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
        rows={paginatedTopics}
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

      <KafkaClusterFormModal disabled={saving} form={clusterForm} onFormChange={setClusterForm} onOpenChange={setClusterCreateOpen} onSubmit={handleCreateCluster} open={clusterCreateOpen} submitLabel="添加" title="添加 Kafka 集群" />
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
      <KafkaTopicFormModal disabled={saving} form={topicForm} onFormChange={setTopicForm} onOpenChange={setTopicCreateOpen} onSubmit={handleCreateTopic} open={topicCreateOpen} submitLabel="创建" title="创建 Kafka Topic" />
      <ConfirmModal confirmLabel="删除" description={`删除后将移除 Kafka 集群「${pendingDeleteCluster?.clusterName ?? ''}」连接配置。`} onClose={() => setPendingDeleteCluster(null)} onConfirm={handleDeleteCluster} open={Boolean(pendingDeleteCluster)} title="删除 Kafka 集群" tone="danger" />
      <ConfirmModal confirmLabel="删除" description={`删除后将从 Kafka 集群删除 Topic「${pendingDeleteTopic?.topicName ?? ''}」。`} onClose={() => setPendingDeleteTopic(null)} onConfirm={handleDeleteTopic} open={Boolean(pendingDeleteTopic)} title="删除 Kafka Topic" tone="danger" />
    </div>
  );
}

function KafkaClusterFormModal({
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
  form: KafkaClusterRequest;
  onFormChange: (form: KafkaClusterRequest) => void;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  open: boolean;
  submitLabel: string;
  title: string;
}) {
  const securityProtocol = form.securityProtocol || 'PLAINTEXT';
  const usesSasl = securityProtocol.startsWith('SASL_');
  const canSubmit = Boolean(form.clusterName.trim() && form.bootstrapServers.trim());

  return (
    <Modal disabled={disabled} submitDisabled={disabled || !canSubmit} onOpenChange={onOpenChange} open={open} submitLabel={submitLabel} title={title} onSubmit={onSubmit}>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="集群名称" value={form.clusterName} onChange={(event) => onFormChange({ ...form, clusterName: event.target.value })} placeholder="kafka-prod" required error={open && !form.clusterName.trim() ? '请输入集群名称' : undefined} />
        <SelectField
          label="安全协议"
          value={securityProtocol}
          onValueChange={(value) => onFormChange({ ...form, securityProtocol: value })}
          required
          options={[
            { label: 'PLAINTEXT', value: 'PLAINTEXT' },
            { label: 'SSL', value: 'SSL' },
            { label: 'SASL_PLAINTEXT', value: 'SASL_PLAINTEXT' },
            { label: 'SASL_SSL', value: 'SASL_SSL' },
          ]}
        />
        <div className="md:col-span-2">
          <Field label="Bootstrap Servers" value={form.bootstrapServers} onChange={(event) => onFormChange({ ...form, bootstrapServers: event.target.value })} placeholder="broker-1:9092,broker-2:9092" required error={open && !form.bootstrapServers.trim() ? '请输入 Bootstrap Servers' : undefined} />
        </div>
        {usesSasl ? (
          <>
            <SelectField
              label="SASL 机制"
              value={form.saslMechanism || 'PLAIN'}
              onValueChange={(value) => onFormChange({ ...form, saslMechanism: value })}
              required
              options={[
                { label: 'PLAIN', value: 'PLAIN' },
                { label: 'SCRAM-SHA-256', value: 'SCRAM-SHA-256' },
                { label: 'SCRAM-SHA-512', value: 'SCRAM-SHA-512' },
              ]}
            />
            <Field label="用户名" value={form.username ?? ''} onChange={(event) => onFormChange({ ...form, username: event.target.value })} placeholder="kafka-user" />
            <Field label="密码" type="password" value={form.password ?? ''} onChange={(event) => onFormChange({ ...form, password: event.target.value })} placeholder="留空表示编辑时不修改" />
          </>
        ) : null}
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
          <Field label="描述" value={form.description ?? ''} onChange={(event) => onFormChange({ ...form, description: event.target.value })} placeholder="Kafka 集群连接资源" />
        </div>
      </div>
    </Modal>
  );
}

function KafkaManageModal({
  activeTab,
  brokerRows,
  brokersFetching,
  brokersLoaded,
  cluster,
  consumerKeyword,
  consumerPage,
  consumerPageCount,
  consumerPageSize,
  consumerRows,
  consumerSummary,
  consumersFetching,
  consumersLoaded,
  consumerTotal,
  disabled,
  onClose,
  onCloseTopicDetail,
  onConsumerKeywordChange,
  onConsumerPageChange,
  onConsumerPageSizeChange,
  onCreateTopic,
  onDeleteTopic,
  onPageChange,
  onPageSizeChange,
  onRefresh,
  onTabChange,
  onViewTopic,
  page,
  pageCount,
  pageSize,
  rows,
  topicSummary,
  cleanupPolicyFilter,
  cleanupPolicyOptions,
  keyword,
  onCleanupPolicyFilterChange,
  onKeywordChange,
  topicsFetching,
  topicsLoaded,
  total,
  viewingTopic,
}: {
  activeTab: KafkaManageTab;
  brokerRows: KafkaBrokerResponse[];
  brokersFetching?: boolean;
  brokersLoaded?: boolean;
  cluster: KafkaClusterResponse | null;
  consumerKeyword: string;
  consumerPage: number;
  consumerPageCount: number;
  consumerPageSize: number;
  consumerRows: KafkaConsumerGroupResponse[];
  consumerSummary: {
    allTotal: number;
    filteredTotal: number;
    activeTotal: number;
    memberTotal: number;
    lagTotal: number;
  };
  consumersFetching?: boolean;
  consumersLoaded?: boolean;
  consumerTotal: number;
  disabled?: boolean;
  onClose: () => void;
  onCloseTopicDetail: () => void;
  onConsumerKeywordChange: (value: string) => void;
  onConsumerPageChange: (page: number) => void;
  onConsumerPageSizeChange: (size: number) => void;
  onCreateTopic: () => void;
  onDeleteTopic: (topic: KafkaTopicResponse) => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  onRefresh: () => void;
  onTabChange: (tab: KafkaManageTab) => void;
  onViewTopic: (topic: KafkaTopicResponse) => void;
  page: number;
  pageCount: number;
  pageSize: number;
  rows: KafkaTopicResponse[];
  topicSummary: {
    allTotal: number;
    filteredTotal: number;
    internalTotal: number;
    partitionTotal: number;
    segmentSizeBytes: number;
    messageTotal: number;
  };
  cleanupPolicyFilter: string;
  cleanupPolicyOptions: string[];
  keyword: string;
  onCleanupPolicyFilterChange: (value: string) => void;
  onKeywordChange: (value: string) => void;
  topicsFetching?: boolean;
  topicsLoaded?: boolean;
  total: number;
  viewingTopic: KafkaTopicResponse | null;
}) {
  const activeFetching = activeTab === 'brokers'
    ? brokersFetching
    : activeTab === 'topics'
      ? topicsFetching
      : consumersFetching;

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
      title={cluster?.clusterName ?? 'Kafka 集群详情'}
      titleExtra={<ConnectionStatusBadge status={connectionStatusLabel(cluster?.connectionStatus)} />}
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex h-10 shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-slate-50 px-4">
          <div className="min-w-0 truncate text-xs font-bold text-slate-500" title={cluster?.bootstrapServers}>
            {cluster?.bootstrapServers ?? '-'}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <InfoBlock label="安全协议" value={cluster?.securityProtocol} />
            <InfoBlock label="Brokers" value={brokersLoaded ? String(brokerRows[0]?.clusterBrokerCount ?? brokerRows.length) : '-'} />
            <InfoBlock label="Topics" value={topicsLoaded ? String(topicSummary.allTotal) : '-'} />
            <InfoBlock label="Consumers" value={consumersLoaded ? String(consumerSummary.allTotal) : '-'} />
          </div>
        </div>
        <div className="flex shrink-0 flex-col gap-3 border-b border-border-subtle px-4 py-2.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 flex-1 flex-col gap-3 md:flex-row md:items-center">
            <div className="inline-flex w-fit rounded-lg bg-slate-100 p-0.5">
            {(['brokers', 'topics', 'consumers'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => onTabChange(tab)}
                className={`inline-flex h-8 items-center rounded-md px-3 text-xs font-bold transition ${activeTab === tab ? 'bg-white text-primary shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
              >
                {tab === 'brokers' ? 'Brokers' : tab === 'topics' ? 'Topics' : 'Consumers'}
              </button>
            ))}
            </div>
            {activeTab !== 'brokers' ? <div className="relative w-full max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={activeTab === 'topics' ? keyword : consumerKeyword}
                onChange={(event) => {
                  if (activeTab === 'topics') {
                    onKeywordChange(event.target.value);
                  } else {
                    onConsumerKeywordChange(event.target.value);
                  }
                }}
                placeholder={activeTab === 'topics' ? '搜索 Topic、策略、保留时间' : '搜索 Consumer Group、状态、Coordinator'}
                className="h-9 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-sm placeholder-slate-400 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
              />
            </div> : null}
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" className="h-8" disabled={disabled || activeFetching} onClick={onRefresh}>
              <RefreshCw className={`h-3.5 w-3.5 ${activeFetching ? 'animate-spin' : ''}`} />
              刷新
            </Button>
            {activeTab === 'topics' ? <Button size="sm" className="h-8" variant="primary" disabled={disabled || !cluster?.id} onClick={onCreateTopic}>创建 Topic</Button> : null}
          </div>
        </div>
        <div className={cn('min-h-0 flex-1', activeTab === 'topics' ? 'overflow-hidden' : 'overflow-y-auto')}>
          {activeTab === 'brokers' ? (
            <KafkaBrokersTable brokersFetching={brokersFetching} brokersLoaded={brokersLoaded} rows={brokerRows} />
          ) : activeTab === 'topics' ? (
            <KafkaTopicsMasterDetail
              cleanupPolicyFilter={cleanupPolicyFilter}
              cleanupPolicyOptions={cleanupPolicyOptions}
              disabled={disabled}
              onCloseDetail={onCloseTopicDetail}
              onCleanupPolicyFilterChange={onCleanupPolicyFilterChange}
              onDeleteTopic={onDeleteTopic}
              onPageChange={onPageChange}
              onPageSizeChange={onPageSizeChange}
              onViewTopic={onViewTopic}
              page={page}
              pageCount={pageCount}
              pageSize={pageSize}
              rows={rows}
              selectedTopic={viewingTopic}
              summary={topicSummary}
              topicsFetching={topicsFetching}
              topicsLoaded={topicsLoaded}
              total={total}
            />
          ) : <KafkaConsumersTable consumersFetching={consumersFetching} consumersLoaded={consumersLoaded} rows={consumerRows} summary={consumerSummary} />}
        </div>
        {activeTab === 'consumers' ? (
          <TablePagination
            disabled={disabled || consumersFetching}
            end={Math.min(consumerPage * consumerPageSize, consumerTotal)}
            onPageChange={onConsumerPageChange}
            onPageSizeChange={onConsumerPageSizeChange}
            page={consumerPage}
            pageCount={consumerPageCount}
            pageSize={consumerPageSize}
            start={consumerTotal === 0 ? 0 : (consumerPage - 1) * consumerPageSize + 1}
            total={consumerTotal}
          />
        ) : null}
      </div>
    </Modal>
  );
}

function KafkaTopicsMasterDetail({
  cleanupPolicyFilter,
  cleanupPolicyOptions,
  disabled,
  onCloseDetail,
  onCleanupPolicyFilterChange,
  onDeleteTopic,
  onPageChange,
  onPageSizeChange,
  onViewTopic,
  page,
  pageCount,
  pageSize,
  rows,
  selectedTopic,
  summary,
  topicsFetching,
  topicsLoaded,
  total,
}: {
  cleanupPolicyFilter: string;
  cleanupPolicyOptions: string[];
  disabled?: boolean;
  onCloseDetail: () => void;
  onCleanupPolicyFilterChange: (value: string) => void;
  onDeleteTopic: (topic: KafkaTopicResponse) => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  onViewTopic: (topic: KafkaTopicResponse) => void;
  page: number;
  pageCount: number;
  pageSize: number;
  rows: KafkaTopicResponse[];
  selectedTopic: KafkaTopicResponse | null;
  summary: {
    allTotal: number;
    filteredTotal: number;
    internalTotal: number;
    partitionTotal: number;
    segmentSizeBytes: number;
    messageTotal: number;
  };
  topicsFetching?: boolean;
  topicsLoaded?: boolean;
  total: number;
}) {
  return (
    <div className={cn(
      'flex h-full min-h-0 flex-col bg-slate-50 p-4',
      selectedTopic ? 'min-w-[64rem]' : 'min-w-[70rem]',
    )}>
      <div className="grid shrink-0 grid-cols-6 gap-2 pb-4">
        <TopicStat label="Topics" value={`${summary.filteredTotal} / ${summary.allTotal}`} />
        <TopicStat label="Business" value={formatNumber(summary.filteredTotal - summary.internalTotal)} />
        <TopicStat label="Internal" value={formatNumber(summary.internalTotal)} />
        <TopicStat label="Partitions" value={formatNumber(summary.partitionTotal)} />
        <TopicStat label="Messages" value={formatNumber(summary.messageTotal)} />
        <TopicStat label="Size" value={formatBytes(summary.segmentSizeBytes)} />
      </div>
      <div className={cn(
        'grid min-h-0 flex-1',
        selectedTopic ? 'grid-cols-[minmax(30rem,0.9fr)_minmax(34rem,1.1fr)] gap-4' : 'grid-cols-1',
      )}>
        <div className="flex min-w-0 flex-col overflow-hidden border border-border-subtle bg-white">
          <div className="min-h-0 flex-1 overflow-auto bg-white">
            <div className="min-w-[1180px]">
              <div className="sticky top-0 z-10 grid h-9 grid-cols-[minmax(14rem,1.6fr)_minmax(6rem,0.65fr)_minmax(7rem,0.75fr)_minmax(9rem,1fr)_minmax(7rem,0.75fr)_minmax(8rem,0.9fr)_minmax(9rem,1fr)_minmax(8rem,0.9fr)_5rem] items-center gap-3 border-b border-border-subtle bg-slate-50/95 px-4 text-xs font-semibold text-slate-500">
              <span>Topic</span>
              <span>Partitions</span>
              <span title="Out of sync replicas">Out Of Sync</span>
              <span>Replication Factor</span>
              <span>Messages</span>
              <span>Size</span>
              <ColumnFilterHeader
                activeValue={cleanupPolicyFilter}
                label="Cleanup Policy"
                onChange={onCleanupPolicyFilterChange}
                options={[
                  { key: 'all', label: '全部' },
                  ...cleanupPolicyOptions.map((option) => ({ key: option, label: option })),
                ]}
              />
              <span>Retention</span>
              <span className="text-right">Actions</span>
            </div>
              {topicsFetching && !topicsLoaded ? (
                <div className="px-5 py-12 text-center text-sm font-medium text-slate-400">正在读取 Kafka Topic...</div>
              ) : rows.length > 0 ? rows.map((topic) => {
                const selected = selectedTopic?.topicName === topic.topicName;
                return (
                  <div
                    key={topic.topicName}
                    className={cn(
                      'grid h-9 cursor-pointer grid-cols-[minmax(14rem,1.6fr)_minmax(6rem,0.65fr)_minmax(7rem,0.75fr)_minmax(9rem,1fr)_minmax(7rem,0.75fr)_minmax(8rem,0.9fr)_minmax(9rem,1fr)_minmax(8rem,0.9fr)_5rem] items-center gap-3 border-b border-border-subtle px-4 text-xs font-medium transition',
                      selected ? 'bg-primary/5' : 'hover:bg-slate-50',
                    )}
                    onClick={() => onViewTopic(topic)}
                  >
                  <span className="flex min-w-0 items-center gap-2 font-bold text-slate-900">
                    <span className="min-w-0 truncate" title={topic.topicName}>{topic.topicName}</span>
                    {topic.internal ? <span className="shrink-0 border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">Internal</span> : null}
                  </span>
                  <span className="text-slate-600">{topic.partitionCount ?? '-'}</span>
                  <span className={topic.outOfSyncReplicaCount ? 'font-semibold text-red-600' : 'text-slate-600'}>{topic.outOfSyncReplicaCount ?? 0}</span>
                  <span className="text-slate-600">{topic.replicationFactor ?? '-'}</span>
                  <span className="text-slate-600">{formatNumber(topic.messageCount)}</span>
                  <span className="truncate text-slate-600" title={formatTopicSize(topic.segmentSizeBytes, topic.segmentCount)}>
                    {formatTopicSize(topic.segmentSizeBytes, topic.segmentCount)}
                  </span>
                  <span className="truncate text-slate-600" title={topic.cleanupPolicy}>{topic.cleanupPolicy ?? '-'}</span>
                  <span className="truncate text-slate-600" title={topic.retentionMs}>{formatRetention(topic.retentionMs)}</span>
                  <span className="flex justify-end gap-2">
                    <ResourceActionButton label={selected ? '关闭详情' : '查看详情'} onClick={(event) => {
                      event.stopPropagation();
                      onViewTopic(topic);
                    }}>
                      {selected ? <X className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </ResourceActionButton>
                    <ResourceActionButton tone="danger" label="删除" onClick={(event) => {
                      event.stopPropagation();
                      onDeleteTopic(topic);
                    }}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </ResourceActionButton>
                  </span>
                  </div>
                );
              }) : (
                <div className="px-5 py-12 text-center text-sm font-medium text-slate-400">当前 Kafka 集群暂无 Topic。</div>
              )}
            </div>
          </div>
          <TablePagination
            disabled={disabled || topicsFetching}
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
        {selectedTopic ? (
          <div className="flex min-h-0 min-w-0 flex-col overflow-hidden border border-border-subtle bg-white">
            <KafkaTopicDetailContent key={selectedTopic.topicName} onClose={onCloseDetail} topic={selectedTopic} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

function KafkaTopicDetailContent({
  onClose,
  topic,
}: {
  onClose: () => void;
  topic: KafkaTopicResponse;
}) {
  const [activeTab, setActiveTab] = useState<KafkaTopicDetailTab>('overview');
  const [configKeyword, setConfigKeyword] = useState('');
  const configEntries = useMemo(
    () => (topic.configEntries ?? []).filter((entry) => {
      const keyword = configKeyword.trim().toLowerCase();
      return !keyword || [entry.name, entry.value, entry.source].join(' ').toLowerCase().includes(keyword);
    }),
    [configKeyword, topic.configEntries],
  );
  const partitions = topic.partitions ?? [];
  const healthyPartitions = partitions.filter((partition) =>
    partition.leader !== undefined
    && partition.leader !== null
    && (partition.replicas?.length ?? 0) === (partition.inSyncReplicas?.length ?? 0),
  ).length;
  const importantConfigs = (topic.configEntries ?? []).filter((entry) =>
    ['cleanup.policy', 'retention.ms', 'retention.bytes', 'segment.bytes', 'max.message.bytes', 'min.insync.replicas']
      .includes(entry.name ?? ''),
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex shrink-0 flex-col gap-2 border-b border-border-subtle bg-white px-4 py-3 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-2">
              <h4 className="truncate text-sm font-bold text-slate-900" title={topic.topicName}>{topic.topicName}</h4>
              {topic.internal ? <span className="shrink-0 border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">Internal</span> : null}
            </div>
            <div className="mt-1 text-xs font-medium text-slate-400">
              {topic.partitionCount ?? 0} partitions · replication factor {topic.replicationFactor ?? '-'}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <div className="inline-flex w-fit rounded-lg bg-slate-200/70 p-0.5">
              {(['overview', 'partitions', 'configs'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  className={cn(
                    'inline-flex h-8 items-center rounded-md px-3 text-xs font-bold transition',
                    activeTab === tab ? 'bg-white text-primary shadow-sm' : 'text-slate-500 hover:text-slate-800',
                  )}
                  onClick={() => setActiveTab(tab)}
                >
                  {tab === 'overview' ? 'Overview' : tab === 'partitions' ? 'Partitions' : 'Configs'}
                </button>
              ))}
            </div>
            <ResourceActionButton label="关闭详情" onClick={onClose}>
              <X className="h-3.5 w-3.5" />
            </ResourceActionButton>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50 p-4">
          {activeTab === 'overview' ? (
            <div className="grid gap-4">
              <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
                <TopicStat label="Partitions" value={formatNumber(topic.partitionCount)} />
                <TopicStat label="Replication Factor" value={formatNumber(topic.replicationFactor)} />
                <TopicStat label="Messages" value={formatNumber(topic.messageCount)} />
                <TopicStat label="Size" value={formatBytes(topic.segmentSizeBytes)} />
                <TopicStat label="Out Of Sync" value={formatNumber(topic.outOfSyncReplicaCount)} />
                <TopicStat label="Healthy Partitions" value={partitions.length ? `${healthyPartitions} / ${partitions.length}` : '-'} />
              </div>
              <div className="overflow-hidden border border-border-subtle bg-white">
                <div className="border-b border-border-subtle bg-slate-50/70 px-5 py-3 text-xs font-semibold text-slate-500">关键配置</div>
                <div className="grid md:grid-cols-2">
                  {importantConfigs.length > 0 ? importantConfigs.map((entry) => (
                    <div key={entry.name} className="grid min-w-0 grid-cols-[minmax(9rem,0.8fr)_minmax(0,1.2fr)] gap-4 border-b border-border-subtle px-5 py-3 text-xs md:odd:border-r">
                      <span className="break-all font-semibold text-slate-600">{entry.name}</span>
                      <span className="break-all text-slate-800">{formatTopicConfigValue(entry.name, entry.value)}</span>
                    </div>
                  )) : (
                    <div className="px-5 py-10 text-center text-sm font-medium text-slate-400 md:col-span-2">暂无可读取的 Topic 配置。</div>
                  )}
                </div>
              </div>
            </div>
          ) : activeTab === 'partitions' ? (
            <div className="overflow-hidden border border-border-subtle bg-white">
              <div className="overflow-x-auto">
                <div className="min-w-[960px]">
                  <div className="grid h-10 grid-cols-[6rem_6rem_minmax(0,1fr)_minmax(0,1fr)_8rem_8rem_8rem_7rem] items-center gap-4 border-b border-border-subtle bg-slate-50/70 px-5 text-xs font-semibold text-slate-500">
                    <span>Partition</span>
                    <span>Leader</span>
                    <span>Replicas</span>
                    <span>ISR</span>
                    <span>Earliest Offset</span>
                    <span>Latest Offset</span>
                    <span>Messages</span>
                    <span>Status</span>
                  </div>
                  {partitions.length > 0 ? partitions.map((partition) => {
                    const inSync = (partition.replicas?.length ?? 0) === (partition.inSyncReplicas?.length ?? 0);
                    const online = partition.leader !== undefined && partition.leader !== null;
                    return (
                      <div key={partition.partition} className="grid grid-cols-[6rem_6rem_minmax(0,1fr)_minmax(0,1fr)_8rem_8rem_8rem_7rem] items-center gap-4 border-b border-border-subtle px-5 py-3 text-xs font-medium last:border-b-0 hover:bg-slate-50">
                        <span className="font-bold text-slate-900">{formatNullable(partition.partition)}</span>
                        <span className={online ? 'text-slate-600' : 'font-semibold text-red-600'}>{formatNullable(partition.leader)}</span>
                        <span className="break-words text-slate-600">{formatBrokerIds(partition.replicas)}</span>
                        <span className={inSync ? 'break-words text-slate-600' : 'break-words font-semibold text-red-600'}>{formatBrokerIds(partition.inSyncReplicas)}</span>
                        <span className="text-slate-600">{formatNumber(partition.earliestOffset)}</span>
                        <span className="text-slate-600">{formatNumber(partition.latestOffset)}</span>
                        <span className="text-slate-600">{formatNumber(partition.messageCount)}</span>
                        <span className={cn('font-semibold', online && inSync ? 'text-emerald-700' : 'text-red-600')}>
                          {online && inSync ? 'Healthy' : !online ? 'Offline' : 'Out of sync'}
                        </span>
                      </div>
                    );
                  }) : (
                    <div className="px-5 py-12 text-center text-sm font-medium text-slate-400">暂无分区元数据。</div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="grid gap-3">
              <div className="relative max-w-md">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={configKeyword}
                  onChange={(event) => setConfigKeyword(event.target.value)}
                  placeholder="搜索配置名称、值或来源"
                  className="h-9 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-sm placeholder-slate-400 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
                />
              </div>
              <div className="overflow-hidden border border-border-subtle bg-white">
                <div className="overflow-x-auto">
                  <div className="min-w-[840px]">
                    <div className="grid h-10 grid-cols-[minmax(14rem,1fr)_minmax(18rem,1.4fr)_12rem_7rem] items-center gap-4 border-b border-border-subtle bg-slate-50/70 px-5 text-xs font-semibold text-slate-500">
                      <span>Name</span>
                      <span>Value</span>
                      <span>Source</span>
                      <span>Read Only</span>
                    </div>
                    {configEntries.length > 0 ? configEntries.map((entry) => (
                      <div key={entry.name} className="grid grid-cols-[minmax(14rem,1fr)_minmax(18rem,1.4fr)_12rem_7rem] items-start gap-4 border-b border-border-subtle px-5 py-3 text-xs font-medium last:border-b-0 hover:bg-slate-50">
                        <span className="break-all font-semibold text-slate-800">{entry.name}</span>
                        <span className="break-all font-mono text-slate-600">{entry.value ?? '-'}</span>
                        <span className="break-words text-slate-500">{formatConfigSource(entry.source)}</span>
                        <span className="text-slate-600">{entry.readOnly ? 'Yes' : 'No'}</span>
                      </div>
                    )) : (
                      <div className="px-5 py-12 text-center text-sm font-medium text-slate-400">
                        {(topic.configEntries?.length ?? 0) === 0 ? '暂无可读取的 Topic 配置。' : '没有匹配的配置'}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
    </div>
  );
}

function KafkaBrokersTable({ brokersFetching, brokersLoaded, rows }: { brokersFetching?: boolean; brokersLoaded?: boolean; rows: KafkaBrokerResponse[] }) {
  const summary = rows[0];
  const clusterReplicaCount = addNullable(summary?.clusterInSyncReplicaCount, summary?.clusterOutOfSyncReplicaCount);
  const clusterOfflinePartitionCount = subtractNullable(summary?.clusterPartitionCount, summary?.clusterOnlinePartitionCount);
  const hasOfflinePartitions = Boolean(clusterOfflinePartitionCount && clusterOfflinePartitionCount > 0);
  const hasActiveController = summary?.clusterActiveControllerId !== undefined && summary?.clusterActiveControllerId !== null;
  const allReplicasInSync = clusterReplicaCount !== undefined && summary?.clusterInSyncReplicaCount === clusterReplicaCount;

  return (
    <div className="grid min-w-0 gap-4 bg-slate-50 p-4">
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <MetricGroup title="Uptime">
          <MetricBlock label="Broker Count" value={String(summary?.clusterBrokerCount ?? rows.length)} />
          <MetricBlock alert={!hasActiveController} label="Active Controller" value={hasActiveController ? formatNullable(summary?.clusterActiveControllerId) : 'No Active Controller'} valueTone={hasActiveController ? 'normal' : 'danger'} />
          <MetricBlock label="Version" value={summary?.clusterVersion || '-'} />
        </MetricGroup>
        <MetricGroup title="Partitions">
          <MetricBlock alert alertTone={hasOfflinePartitions ? 'danger' : 'success'} label="Online" value={formatPair(summary?.clusterOnlinePartitionCount, summary?.clusterPartitionCount)} valueTone={hasOfflinePartitions ? 'danger' : 'normal'} />
          <MetricBlock alert alertTone={summary?.clusterUnderReplicatedPartitionCount ? 'danger' : 'success'} label="URP" title="Under replicated partitions" value={formatNullable(summary?.clusterUnderReplicatedPartitionCount)} valueTone={summary?.clusterUnderReplicatedPartitionCount ? 'danger' : 'muted'} />
          <MetricBlock alert alertTone={allReplicasInSync ? 'success' : 'danger'} label="In Sync Replicas" value={formatPair(summary?.clusterInSyncReplicaCount, clusterReplicaCount)} valueTone={allReplicasInSync ? 'normal' : 'danger'} />
          <MetricBlock label="Out Of Sync Replicas" value={formatNullable(summary?.clusterOutOfSyncReplicaCount)} />
        </MetricGroup>
      </div>
      <div className="overflow-hidden border border-border-subtle bg-white">
        <div className="overflow-x-auto">
          <div className="min-w-[1120px]">
            <div className="sticky top-0 z-10 grid h-10 grid-cols-8 items-center gap-4 border-b border-border-subtle bg-slate-50/70 px-5 text-xs font-semibold text-slate-500">
              <span>Broker ID</span>
              <span>Disk Usage</span>
              <span>Partitions Skew</span>
              <span>Leaders</span>
              <span>Leader Skew</span>
              <span>Online Partitions</span>
              <span>Port</span>
              <span>Host</span>
            </div>
            {brokersFetching && !brokersLoaded ? (
              <div className="px-5 py-12 text-center text-sm font-medium text-slate-400">正在读取 Kafka Brokers...</div>
            ) : rows.length > 0 ? (
              rows.map((broker) => (
                <div key={broker.brokerId} className="grid grid-cols-8 items-center gap-4 border-b border-border-subtle px-5 py-3 last:border-b-0 text-xs font-medium transition hover:bg-slate-50">
                  <span className="min-w-0 font-bold text-slate-900">
                    {broker.brokerId}
                    {broker.controller ? <span className="ml-1 rounded-full border border-primary/20 bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary">Controller</span> : null}
                  </span>
                  <span className="min-w-0 text-slate-600">
                    <span className="block">{formatBytes(broker.diskUsageBytes)}</span>
                    <span className="block text-[10px] font-semibold text-slate-400">{formatSegmentCount(broker.segmentCount)}</span>
                  </span>
                  <span className={skewClassName(broker.partitionSkewPercent)}>{formatSkew(broker.partitionSkewPercent)}</span>
                  <span className="text-slate-600">{broker.leaderCount ?? '-'}</span>
                  <span className={skewClassName(broker.leaderSkewPercent)}>{formatSkew(broker.leaderSkewPercent)}</span>
                  <span className={broker.onlinePartitionCount !== broker.partitionCount ? 'text-red-600' : 'text-slate-600'}>{formatPair(broker.onlinePartitionCount, broker.partitionCount)}</span>
                  <span className="text-slate-600">{broker.port ?? '-'}</span>
                  <span className="min-w-0 break-all text-slate-600">{broker.host}</span>
                </div>
              ))
            ) : (
              <div className="px-5 py-12 text-center text-sm font-medium text-slate-400">当前 Kafka 集群暂无 Broker 信息。</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function KafkaConsumersTable({
  consumersFetching,
  consumersLoaded,
  rows,
  summary,
}: {
  consumersFetching?: boolean;
  consumersLoaded?: boolean;
  rows: KafkaConsumerGroupResponse[];
  summary: {
    allTotal: number;
    filteredTotal: number;
    activeTotal: number;
    memberTotal: number;
    lagTotal: number;
  };
}) {
  return (
    <div className="grid min-w-0 gap-4 bg-slate-50 p-4">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <TopicStat label="Consumer Groups" value={`${summary.filteredTotal} / ${summary.allTotal}`} />
        <TopicStat label="Stable" value={String(summary.activeTotal)} />
        <TopicStat label="Members" value={formatNumber(summary.memberTotal)} />
        <TopicStat label="Consumer Lag" value={formatNumber(summary.lagTotal)} />
      </div>
      <div className="overflow-hidden border border-border-subtle bg-white">
        <div className="overflow-x-auto">
          <div className="min-w-[920px]">
            <div className="sticky top-0 z-10 grid h-10 grid-cols-[minmax(0,1.5fr)_8rem_8rem_9rem_9rem_9rem] items-center gap-4 border-b border-border-subtle bg-slate-50/70 px-5 text-xs font-semibold text-slate-500">
              <span>Group ID</span>
              <span>Num Of Members</span>
              <span>Num Of Topics</span>
              <span>Consumer Lag</span>
              <span>Coordinator</span>
              <span>State</span>
            </div>
            {consumersFetching && !consumersLoaded ? (
              <div className="px-5 py-12 text-center text-sm font-medium text-slate-400">正在读取 Kafka Consumers...</div>
            ) : rows.length > 0 ? (
              rows.map((consumer) => (
                <div key={consumer.groupId} className="grid grid-cols-[minmax(0,1.5fr)_8rem_8rem_9rem_9rem_9rem] items-center gap-4 border-b border-border-subtle px-5 py-3 last:border-b-0 text-xs font-medium transition hover:bg-slate-50">
                  <span className="min-w-0 break-words font-bold text-slate-900">{consumer.groupId}</span>
                  <span className="text-slate-600">{consumer.memberCount ?? 0}</span>
                  <span className="text-slate-600">{consumer.topicCount ?? 0}</span>
                  <span className={consumer.consumerLag ? 'font-semibold text-amber-700' : 'text-slate-600'}>{formatNumber(consumer.consumerLag)}</span>
                  <span className="text-slate-600">{formatNullable(consumer.coordinatorId)}</span>
                  <span><KafkaConsumerStateBadge state={consumer.state} /></span>
                </div>
              ))
            ) : (
              <div className="px-5 py-12 text-center text-sm font-medium text-slate-400">当前 Kafka 集群暂无 Consumer Group。</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function MetricGroup({ children, title }: { children: ReactNode; title: string }) {
  return (
    <section className="min-w-0">
      <h5 className="mb-2 px-1 text-sm font-semibold text-slate-500">{title}</h5>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-0.5 overflow-hidden border border-border-subtle bg-slate-200/70">
        {children}
      </div>
    </section>
  );
}

function MetricBlock({
  alert,
  alertTone = 'danger',
  label,
  title,
  value,
  valueTone = 'normal',
}: {
  alert?: boolean;
  alertTone?: 'success' | 'danger';
  label: string;
  title?: string;
  value: string;
  valueTone?: 'normal' | 'muted' | 'danger';
}) {
  return (
    <div className="flex h-[68px] min-w-[9rem] flex-col justify-center bg-white px-4 py-3 text-slate-800">
      <div className="flex items-center gap-2 text-xs font-medium text-slate-400" title={title}>
        <span>{label}</span>
        {alert ? <span className={cn('h-1.5 w-1.5 rounded-full', alertTone === 'success' ? 'bg-emerald-500' : 'bg-red-500')} /> : null}
      </div>
      <div
        className={cn(
          'mt-1 truncate text-sm font-semibold',
          valueTone === 'danger' ? 'text-red-600' : valueTone === 'muted' ? 'text-slate-400' : 'text-slate-800',
        )}
        title={value}
      >
        {value}
      </div>
    </div>
  );
}

function InfoBlock({ label, value }: { label: string; value?: string }) {
  return (
    <span className="inline-flex h-6 max-w-[12rem] items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2 text-xs font-bold text-slate-600">
      <span className="shrink-0 text-slate-400">{label}</span>
      <span className="min-w-0 truncate text-slate-700" title={value}>
        {value || '-'}
      </span>
    </span>
  );
}

function KafkaConsumerStateBadge({ state }: { state?: string }) {
  const normalized = (state ?? '').toUpperCase();
  const active = normalized === 'STABLE';
  return (
    <span className={cn(
      'inline-flex h-6 items-center border px-2 text-xs font-bold',
      active ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-slate-100 text-slate-600',
    )}
    >
      {state || '-'}
    </span>
  );
}

function TopicStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 border border-border-subtle bg-white px-3 py-2">
      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</div>
      <div className="mt-1 truncate text-sm font-semibold text-slate-800" title={value}>{value}</div>
    </div>
  );
}

function formatNullable(value?: number) {
  return value === undefined || value === null ? '-' : String(value);
}

function formatPair(value?: number, total?: number) {
  if (value === undefined || value === null || total === undefined || total === null) return '-';
  return `${value} of ${total}`;
}

function addNullable(left?: number, right?: number) {
  if (left === undefined || left === null || right === undefined || right === null) return undefined;
  return left + right;
}

function subtractNullable(left?: number, right?: number) {
  if (left === undefined || left === null || right === undefined || right === null) return undefined;
  return left - right;
}

function formatSkew(value?: number) {
  if (value === undefined || value === null) return '-';
  const prefix = value > 0 ? '+' : '';
  return `${prefix}${value}%`;
}

function skewClassName(value?: number) {
  if (value === undefined || value === null || value === 0) return 'text-slate-600';
  if (value >= 20) return 'text-red-600';
  if (value >= 10) return 'text-amber-700';
  return 'text-slate-600';
}

function formatBytes(value?: number) {
  if (value === undefined || value === null) return '-';
  if (value < 1024) return `${value} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let size = value / 1024;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex++;
  }
  return `${size.toFixed(size >= 100 ? 0 : 2)} ${units[unitIndex]}`;
}

function formatNumber(value?: number) {
  if (value === undefined || value === null) return '-';
  return new Intl.NumberFormat('zh-CN').format(value);
}

function formatSegmentCount(value?: number) {
  if (value === undefined || value === null) return 'N/A';
  return `${value} segment(s)`;
}

function formatTopicSize(sizeBytes?: number, segmentCount?: number) {
  const size = formatBytes(sizeBytes);
  if (segmentCount === undefined || segmentCount === null) return size;
  return `${size} · ${segmentCount} segments`;
}

function formatBrokerIds(values?: number[]) {
  return values?.length ? values.join(', ') : '-';
}

function formatConfigSource(source?: string) {
  if (!source) return '-';
  const labels: Record<string, string> = {
    DEFAULT_CONFIG: 'Default',
    DYNAMIC_BROKER_CONFIG: 'Dynamic broker',
    DYNAMIC_DEFAULT_BROKER_CONFIG: 'Dynamic broker default',
    DYNAMIC_TOPIC_CONFIG: 'Dynamic topic',
    STATIC_BROKER_CONFIG: 'Static broker',
    UNKNOWN: 'Unknown',
  };
  return labels[source] ?? source;
}

function formatTopicConfigValue(name?: string, value?: string) {
  if (!value) return '-';
  if (name === 'retention.ms') return `${value} (${formatRetention(value)})`;
  if (name === 'retention.bytes' || name === 'segment.bytes' || name === 'max.message.bytes') {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? `${value} (${formatBytes(parsed)})` : value;
  }
  return value;
}

function KafkaTopicFormModal({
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
  form: KafkaTopicForm;
  onFormChange: (form: KafkaTopicForm) => void;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  open: boolean;
  submitLabel: string;
  title: string;
}) {
  const partitionCount = Number(form.partitions);
  const replicationFactor = Number(form.replicationFactor);
  const configsError = validateJsonObject(form.configsJson);
  const canSubmit = Boolean(form.topicName.trim() && partitionCount > 0 && replicationFactor > 0 && !configsError);

  return (
    <Modal disabled={disabled} submitDisabled={disabled || !canSubmit} onOpenChange={onOpenChange} open={open} submitLabel={submitLabel} title={title} onSubmit={onSubmit}>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Topic 名称" value={form.topicName} onChange={(event) => onFormChange({ ...form, topicName: event.target.value })} placeholder="ods.order.events" required error={open && !form.topicName.trim() ? '请输入 Topic 名称' : undefined} />
        <Field label="分区数" type="number" value={form.partitions ?? 1} onChange={(event) => onFormChange({ ...form, partitions: Number(event.target.value) })} min={1} required error={open && partitionCount <= 0 ? '请输入大于 0 的分区数' : undefined} />
        <Field label="副本数" type="number" value={form.replicationFactor ?? 1} onChange={(event) => onFormChange({ ...form, replicationFactor: Number(event.target.value) })} min={1} required error={open && replicationFactor <= 0 ? '请输入大于 0 的副本数' : undefined} />
        <div className="md:col-span-2">
          <Textarea
            error={open ? configsError : undefined}
            hint="可选，填写 Kafka Topic config JSON 对象，例如 retention.ms、cleanup.policy。"
            label="Topic 配置 JSON"
            onChange={(event) => onFormChange({ ...form, configsJson: event.target.value })}
            placeholder={'{\n  "retention.ms": "604800000",\n  "cleanup.policy": "delete"\n}'}
            value={form.configsJson}
          />
        </div>
      </div>
    </Modal>
  );
}

function formatRetention(value?: string) {
  if (!value) return '-';
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return value;
  const days = parsed / 86400000;
  if (Number.isInteger(days) && days >= 1) return `${days} 天`;
  const hours = parsed / 3600000;
  if (Number.isInteger(hours) && hours >= 1) return `${hours} 小时`;
  return value;
}
