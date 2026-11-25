'use client';

import { Select } from '@/components/ui/select';

import { ColumnFilterHeader } from '@/components/data-display/table-column-controls';
import { TablePagination } from '@/components/data-display/table-shell';
import { Button, Tooltip } from '@/components/ui';
import { ResourceActionButton } from '@/features/resource-center/components/resource-action-button';
import { cn } from '@/lib/utils';
import { readKafkaTopicMessages, type KafkaMessageResponse, type KafkaTopicResponse } from '@/shared/api';
import { Eye, Search, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import {
  formatBrokerIds,
  formatBytes,
  formatConfigSource,
  formatNullable,
  formatNumber,
  formatRetention,
  formatTopicConfigValue,
  formatTopicSize,
} from '@/features/resource-center/lib/kafka-format';
import { KafkaTopicDetailTab } from '@/features/resource-center/types/kafka-resources';

const CONFIG_VALUE_OPTIONS: Record<string, { value: string; label: string }[]> = {
  'cleanup.policy': [
    { value: 'delete', label: 'delete（按保留策略清理）' },
    { value: 'compact', label: 'compact（按 key 压缩）' },
    { value: 'compact,delete', label: 'compact,delete（压缩并按保留策略清理）' },
  ],
  'compression.type': ['producer', 'uncompressed', 'gzip', 'snappy', 'lz4', 'zstd'].map((value) => ({ value, label: value })),
  'message.timestamp.type': [
    { value: 'CreateTime', label: 'CreateTime（生产时间）' },
    { value: 'LogAppendTime', label: 'LogAppendTime（写入时间）' },
  ],
  'unclean.leader.election.enable': [
    { value: 'false', label: 'false（关闭）' },
    { value: 'true', label: 'true（开启）' },
  ],
};

export function KafkaTopicsMasterDetail({
  clusterId,
  cleanupPolicyFilter,
  cleanupPolicyOptions,
  disabled,
  onCloseDetail,
  onCleanupPolicyFilterChange,
  onDeleteTopic,
  onPageChange,
  onPageSizeChange,
  onViewTopic,
  onUpdateTopicConfigs,
  updatingTopicConfigs,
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
  clusterId?: number;
  cleanupPolicyFilter: string;
  cleanupPolicyOptions: string[];
  disabled?: boolean;
  onCloseDetail: () => void;
  onCleanupPolicyFilterChange: (value: string) => void;
  onDeleteTopic: (topic: KafkaTopicResponse) => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  onViewTopic: (topic: KafkaTopicResponse) => void;
  onUpdateTopicConfigs: (topic: KafkaTopicResponse, configs: Record<string, string>) => Promise<void>;
  updatingTopicConfigs?: boolean;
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
    <div
      className={cn(
        'flex h-full min-h-0 flex-col bg-slate-50 p-4',
        selectedTopic ? 'min-w-[64rem]' : 'min-w-[70rem]',
      )}
    >
      <div className="grid shrink-0 grid-cols-6 gap-2 pb-4">
        <TopicStat label="Topics" value={`${summary.filteredTotal} / ${summary.allTotal}`} />
        <TopicStat
          label="Business / Page"
          value={formatNumber(summary.filteredTotal - summary.internalTotal)}
        />
        <TopicStat label="Internal / Page" value={formatNumber(summary.internalTotal)} />
        <TopicStat label="Partitions / Page" value={formatNumber(summary.partitionTotal)} />
        <TopicStat label="Messages / Page" value={formatNumber(summary.messageTotal)} />
        <TopicStat label="Size / Page" value={formatBytes(summary.segmentSizeBytes)} />
      </div>
      <div
        className={cn(
          'grid min-h-0 flex-1',
          selectedTopic ? 'grid-cols-[minmax(30rem,0.9fr)_minmax(34rem,1.1fr)] gap-4' : 'grid-cols-1',
        )}
      >
        <div className="flex min-w-0 flex-col overflow-hidden border border-border-subtle bg-white">
          <div className="min-h-0 flex-1 overflow-auto bg-white">
            <div className="min-w-[1180px]">
              <div className="sticky top-0 z-10 grid h-9 grid-cols-[minmax(14rem,1.6fr)_minmax(6rem,0.65fr)_minmax(7rem,0.75fr)_minmax(9rem,1fr)_minmax(7rem,0.75fr)_minmax(8rem,0.9fr)_minmax(9rem,1fr)_minmax(8rem,0.9fr)_5rem] items-center gap-3 border-b border-border-subtle bg-slate-50/95 px-4 text-xs font-semibold text-slate-500">
                <span>Topic</span>
                <span>Partitions</span>
                <Tooltip asChild content="Out of sync replicas">
                  <span>Out Of Sync</span>
                </Tooltip>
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
                <div className="px-5 py-12 text-center text-sm font-medium text-slate-400">
                  正在读取 Kafka Topic...
                </div>
              ) : rows.length > 0 ? (
                rows.map((topic) => {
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
                        <Tooltip asChild content={topic.topicName}>
                          <span className="min-w-0 truncate">{topic.topicName}</span>
                        </Tooltip>
                        {topic.internal ? (
                          <span className="shrink-0 border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                            Internal
                          </span>
                        ) : null}
                      </span>
                      <span className="text-slate-600">{topic.partitionCount ?? '-'}</span>
                      <span
                        className={
                          topic.outOfSyncReplicaCount ? 'font-semibold text-red-600' : 'text-slate-600'
                        }
                      >
                        {topic.outOfSyncReplicaCount ?? 0}
                      </span>
                      <span className="text-slate-600">{topic.replicationFactor ?? '-'}</span>
                      <span className="text-slate-600">{formatNumber(topic.messageCount)}</span>
                      <Tooltip asChild content={formatTopicSize(topic.segmentSizeBytes, topic.segmentCount)}>
                        <span className="truncate text-slate-600">
                          {formatTopicSize(topic.segmentSizeBytes, topic.segmentCount)}
                        </span>
                      </Tooltip>
                      <Tooltip asChild content={topic.cleanupPolicy}>
                        <span className="truncate text-slate-600">{topic.cleanupPolicy ?? '-'}</span>
                      </Tooltip>
                      <Tooltip asChild content={topic.retentionMs}>
                        <span className="truncate text-slate-600">{formatRetention(topic.retentionMs)}</span>
                      </Tooltip>
                      <span className="flex justify-end gap-2">
                        <ResourceActionButton
                          label={selected ? '关闭详情' : '查看详情'}
                          onClick={(event) => {
                            event.stopPropagation();
                            onViewTopic(topic);
                          }}
                        >
                          {selected ? <X className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </ResourceActionButton>
                        <ResourceActionButton
                          tone="danger"
                          label="删除"
                          onClick={(event) => {
                            event.stopPropagation();
                            onDeleteTopic(topic);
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
                  当前 Kafka 集群暂无 Topic。
                </div>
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
            <KafkaTopicDetailContent
              key={selectedTopic.topicName}
              clusterId={clusterId}
              onClose={onCloseDetail}
              onUpdateConfigs={(configs) => onUpdateTopicConfigs(selectedTopic, configs)}
              updatingConfigs={updatingTopicConfigs}
              topic={selectedTopic}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}

function KafkaTopicDetailContent({
  clusterId,
  onClose,
  onUpdateConfigs,
  updatingConfigs,
  topic,
}: {
  clusterId?: number;
  onClose: () => void;
  onUpdateConfigs: (configs: Record<string, string>) => Promise<void>;
  updatingConfigs?: boolean;
  topic: KafkaTopicResponse;
}) {
  const [activeTab, setActiveTab] = useState<KafkaTopicDetailTab>('overview');
  const [editingConfigName, setEditingConfigName] = useState<string | null>(null);
  const [editingConfigValue, setEditingConfigValue] = useState('');
  const [newConfigName, setNewConfigName] = useState('');
  const [newConfigValue, setNewConfigValue] = useState('');
  const [configActionError, setConfigActionError] = useState<string | null>(null);
  const [configKeyword, setConfigKeyword] = useState('');
  const [messages, setMessages] = useState<KafkaMessageResponse[]>([]);
  const [messageKeyword, setMessageKeyword] = useState('');
  const [messageSeekType, setMessageSeekType] = useState<'BEGINNING' | 'LATEST'>('BEGINNING');
  const [messageOffset, setMessageOffset] = useState('');
  const [messagePartition, setMessagePartition] = useState('');
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  useEffect(() => {
    if (!editingConfigName) return;
    const cancelOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest('[data-active-config-editor]') || target.closest('[role="listbox"]')) return;
      setEditingConfigName(null);
    };
    document.addEventListener('pointerdown', cancelOnOutsidePointer);
    return () => document.removeEventListener('pointerdown', cancelOnOutsidePointer);
  }, [editingConfigName]);
  const loadMessages = async () => {
    if (!clusterId) return;
    setMessagesLoading(true);
    setMessagesError(null);
    try {
      const rows = await readKafkaTopicMessages(topic.topicName ?? '', {
        clusterId,
        limit: 100,
        q: messageKeyword.trim() || undefined,
        seekType: messageSeekType,
        offset: messageOffset.trim() ? Number(messageOffset) : undefined,
        partition: messagePartition ? Number(messagePartition) : undefined,
      });
      setMessages(rows ?? []);
    } catch (error) {
      setMessagesError(error instanceof Error ? error.message : '读取消息失败');
      setMessages([]);
    } finally {
      setMessagesLoading(false);
    }
  };
  const configEntries = useMemo(
    () =>
      (topic.configEntries ?? []).filter((entry) => {
        const keyword = configKeyword.trim().toLowerCase();
        return !keyword || [entry.name, entry.value, entry.source].join(' ').toLowerCase().includes(keyword);
      }),
    [configKeyword, topic.configEntries],
  );
  const partitions = topic.partitions ?? [];
  const healthyPartitions = partitions.filter(
    (partition) =>
      partition.leader !== undefined &&
      partition.leader !== null &&
      (partition.replicas?.length ?? 0) === (partition.inSyncReplicas?.length ?? 0),
  ).length;
  const importantConfigs = (topic.configEntries ?? []).filter((entry) =>
    [
      'cleanup.policy',
      'retention.ms',
      'retention.bytes',
      'segment.bytes',
      'max.message.bytes',
      'min.insync.replicas',
    ].includes(entry.name ?? ''),
  );
  const applyConfigChanges = async (name: string, value?: string) => {
    setConfigActionError(null);
    try {
      const overrides = Object.fromEntries(
        (topic.configEntries ?? [])
          .filter((entry) => entry.source === 'DYNAMIC_TOPIC_CONFIG')
          .filter((entry) => entry.name && entry.value !== null && entry.value !== undefined)
          .map((entry) => [entry.name as string, entry.value as string]),
      );
      if (value === undefined) delete overrides[name];
      else overrides[name] = value;
      await onUpdateConfigs(overrides);
      setEditingConfigName(null);
      setNewConfigName('');
      setNewConfigValue('');
    } catch (error) {
      setConfigActionError(error instanceof Error ? error.message : '保存配置失败');
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-col gap-2 border-b border-border-subtle bg-white px-4 py-3 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-2">
            <Tooltip asChild content={topic.topicName}>
              <h4 className="truncate text-sm font-bold text-slate-900">{topic.topicName}</h4>
            </Tooltip>
            {topic.internal ? (
              <span className="shrink-0 border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                Internal
              </span>
            ) : null}
          </div>
          <div className="mt-1 text-xs font-medium text-slate-400">
            {topic.partitionCount ?? 0} partitions · replication factor {topic.replicationFactor ?? '-'}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <div className="inline-flex w-fit rounded-lg bg-slate-200/70 p-0.5">
            {(['overview', 'messages', 'partitions', 'configs'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                className={cn(
                  'inline-flex h-8 items-center rounded-md px-3 text-xs font-bold transition',
                  activeTab === tab
                    ? 'bg-white text-primary shadow-sm'
                    : 'text-slate-500 hover:text-slate-800',
                )}
                onClick={() => setActiveTab(tab)}
              >
                {tab === 'overview'
                  ? 'Overview'
                  : tab === 'messages'
                    ? 'Messages'
                    : tab === 'partitions'
                      ? 'Partitions'
                      : 'Settings'}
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
              <TopicStat
                label="Healthy Partitions"
                value={partitions.length ? `${healthyPartitions} / ${partitions.length}` : '-'}
              />
            </div>
            <div className="overflow-hidden border border-border-subtle bg-white">
              <div className="border-b border-border-subtle bg-slate-50/70 px-5 py-3 text-xs font-semibold text-slate-500">
                关键配置
              </div>
              <div className="grid md:grid-cols-2">
                {importantConfigs.length > 0 ? (
                  importantConfigs.map((entry) => (
                    <div
                      key={entry.name}
                      className="grid min-w-0 grid-cols-[minmax(9rem,0.8fr)_minmax(0,1.2fr)] gap-4 border-b border-border-subtle px-5 py-3 text-xs md:odd:border-r"
                    >
                      <span className="break-all font-semibold text-slate-600">{entry.name}</span>
                      <span className="break-all text-slate-800">
                        {formatTopicConfigValue(entry.name, entry.value)}
                      </span>
                    </div>
                  ))
                ) : (
                  <div className="px-5 py-10 text-center text-sm font-medium text-slate-400 md:col-span-2">
                    暂无可读取的 Topic 配置。
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : activeTab === 'messages' ? (
          <div className="grid gap-3">
            <div className="grid gap-3 border border-border-subtle bg-white px-5 py-3 md:grid-cols-2 xl:grid-cols-5">
              <div>
                <div className="text-sm font-semibold text-slate-800">消息预览</div>
                <div className="mt-1 text-xs text-slate-400">服务端过滤，最多返回 100 条</div>
              </div>
              <label className="text-xs text-slate-500">读取位置<Select aria-label="读取位置" value={messageSeekType} onValueChange={(value) => setMessageSeekType(value as 'BEGINNING' | 'LATEST')} className="mt-1" options={[{ value: 'BEGINNING', label: 'Oldest First' }, { value: 'LATEST', label: 'Latest' }]} /></label>
              <label className="text-xs text-slate-500">Offset<input value={messageOffset} onChange={(event) => setMessageOffset(event.target.value.replace(/[^0-9]/g, ''))} placeholder="可选" className="mt-1 h-8 w-full rounded border border-border px-2 text-sm text-slate-700" /></label>
              <label className="text-xs text-slate-500">Partition<Select aria-label="Partition" value={messagePartition} onValueChange={setMessagePartition} className="mt-1" options={[{ value: '', label: 'All partitions' }, ...(topic.partitions ?? []).filter((item) => item.partition !== undefined).map((item) => ({ value: String(item.partition), label: String(item.partition) }))]} /></label>
              <button type="button" className="h-8 self-end rounded-md bg-primary px-3 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50" disabled={!clusterId || messagesLoading} onClick={loadMessages}>{messagesLoading ? '读取中...' : 'Search'}</button>
            </div>
            <div className="flex items-center gap-3 border border-border-subtle bg-white px-5 py-3">
                <Search className="h-4 w-4 shrink-0 text-slate-400" />
                <input
                  value={messageKeyword}
                  onChange={(event) => setMessageKeyword(event.target.value)}
                  placeholder="搜索消息 key、value、partition 或 offset"
                  className="h-8 min-w-0 flex-1 text-sm outline-none placeholder-slate-400"
                />
                <span className="shrink-0 text-xs text-slate-400">
                  已返回 {messages.length} 条
                </span>
              </div>
            {messagesError ? (
              <div className="border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-700">{messagesError}</div>
            ) : messages.length > 0 ? (
                  <div className="overflow-x-auto rounded-lg border border-border-subtle bg-white">
                    <div className="grid min-w-[900px] grid-cols-[8rem_7rem_12rem_14rem_minmax(18rem,1fr)] border-b border-border-subtle bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-500"><span>Offset</span><span>Partition</span><span>Timestamp</span><span>KeyPreview</span><span>ValuePreview</span></div>
                {messages.map((message, index) => (
                  <details
                    key={`${message.partition ?? 0}-${message.offset ?? index}`}
                    className="group border-b border-border-subtle last:border-b-0"
                  >
                    <summary className="grid cursor-pointer list-none grid-cols-[8rem_7rem_12rem_14rem_minmax(18rem,1fr)] items-center px-4 py-3 text-xs text-slate-600 hover:bg-slate-50">
                      <span>{message.offset ?? '-'}</span><span>{message.partition ?? '-'}</span><span>{message.timestamp ? new Date(message.timestamp).toLocaleString() : '-'}</span><span className="truncate">{message.key ?? '-'}</span><span className="truncate">{message.value ?? '-'}</span>
                    </summary>
                    <pre className="overflow-auto bg-slate-950 p-4 text-xs whitespace-pre-wrap break-all text-slate-100">
                      {highlightJson(JSON.stringify(message, null, 2), messageKeyword)}
                    </pre>
                  </details>
                ))}
                  </div>
            ) : (
              <div className="border border-border-subtle bg-white px-5 py-12 text-center text-sm font-medium text-slate-400">
                点击“查询消息”读取 Topic 数据。
              </div>
            )}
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
                {partitions.length > 0 ? (
                  partitions.map((partition) => {
                    const inSync =
                      (partition.replicas?.length ?? 0) === (partition.inSyncReplicas?.length ?? 0);
                    const online = partition.leader !== undefined && partition.leader !== null;
                    return (
                      <div
                        key={partition.partition}
                        className="grid grid-cols-[6rem_6rem_minmax(0,1fr)_minmax(0,1fr)_8rem_8rem_8rem_7rem] items-center gap-4 border-b border-border-subtle px-5 py-3 text-xs font-medium last:border-b-0 hover:bg-slate-50"
                      >
                        <span className="font-bold text-slate-900">
                          {formatNullable(partition.partition)}
                        </span>
                        <span className={online ? 'text-slate-600' : 'font-semibold text-red-600'}>
                          {formatNullable(partition.leader)}
                        </span>
                        <span className="break-words text-slate-600">
                          {formatBrokerIds(partition.replicas)}
                        </span>
                        <span
                          className={
                            inSync ? 'break-words text-slate-600' : 'break-words font-semibold text-red-600'
                          }
                        >
                          {formatBrokerIds(partition.inSyncReplicas)}
                        </span>
                        <span className="text-slate-600">{formatNumber(partition.earliestOffset)}</span>
                        <span className="text-slate-600">{formatNumber(partition.latestOffset)}</span>
                        <span className="text-slate-600">{formatNumber(partition.messageCount)}</span>
                        <span
                          className={cn(
                            'font-semibold',
                            online && inSync ? 'text-emerald-700' : 'text-red-600',
                          )}
                        >
                          {online && inSync ? 'Healthy' : !online ? 'Offline' : 'Out of sync'}
                        </span>
                      </div>
                    );
                  })
                ) : (
                  <div className="px-5 py-12 text-center text-sm font-medium text-slate-400">
                    暂无分区元数据。
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3 border border-border-subtle bg-white px-4 py-3">
              <div>
                <div className="text-sm font-semibold text-slate-800">Topic 配置</div>
                <div className="mt-1 text-xs text-slate-500">修改 Topic 单独设置的值。恢复默认值后会显示 Kafka 当前生效的继承值；集群设置了覆盖时，使用集群值。</div>
              </div>
            </div>
            <form
              className="grid gap-2 border border-border-subtle bg-white p-3 md:grid-cols-[minmax(12rem,0.8fr)_minmax(12rem,1fr)_auto] md:items-end"
              onSubmit={(event) => {
                event.preventDefault();
                if (newConfigName.trim()) void applyConfigChanges(newConfigName.trim(), newConfigValue);
              }}
            >
              <label className="grid gap-1 text-xs font-semibold text-slate-600">
                Name
                <input value={newConfigName} onChange={(event) => setNewConfigName(event.target.value)} placeholder="例如 retention.bytes" className="h-9 rounded-md border border-border px-3 font-mono text-sm font-normal text-slate-800 outline-none focus:border-primary" />
              </label>
              <label className="grid gap-1 text-xs font-semibold text-slate-600">
                Value
                <input value={newConfigValue} onChange={(event) => setNewConfigValue(event.target.value)} placeholder="输入配置值" className="h-9 rounded-md border border-border px-3 font-mono text-sm font-normal text-slate-800 outline-none focus:border-primary" />
              </label>
              <Button type="submit" size="sm" variant="primary" disabled={!clusterId || !newConfigName.trim() || updatingConfigs}>添加配置</Button>
            </form>
            {configActionError ? <div role="alert" className="border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">{configActionError}</div> : null}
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
                <div className="min-w-[544px]">
                  <div className="grid h-10 grid-cols-[minmax(6rem,1fr)_minmax(7rem,1.2fr)_6rem_4rem_8rem] items-center gap-1 border-b border-border-subtle bg-slate-50/70 px-2 text-xs font-semibold text-slate-500">
                    <span>Name</span>
                    <span>Value</span>
                    <span>Source</span>
                    <span>Read Only</span>
                    <span>操作</span>
                  </div>
                  {configEntries.length > 0 ? (
                    configEntries.map((entry) => (
                      <div
                        key={entry.name}
                        data-active-config-editor={editingConfigName === entry.name ? '' : undefined}
                        className="grid grid-cols-[minmax(6rem,1fr)_minmax(7rem,1.2fr)_6rem_4rem_8rem] items-center gap-1 border-b border-border-subtle px-2 py-3 text-xs font-medium last:border-b-0 hover:bg-slate-50"
                      >
                        <span className="break-all font-semibold text-slate-800">{entry.name}</span>
                        {editingConfigName === entry.name ? (
                          CONFIG_VALUE_OPTIONS[entry.name ?? ''] ? (
                            <Select
                              aria-label={`修改 ${entry.name} 的值`}
                              value={editingConfigValue}
                              onValueChange={setEditingConfigValue}
                              options={CONFIG_VALUE_OPTIONS[entry.name ?? '']}
                              className="h-8 min-w-0 text-xs"
                            />
                          ) : (
                            <input autoFocus value={editingConfigValue} onChange={(event) => setEditingConfigValue(event.target.value)} className="h-8 min-w-0 rounded border border-primary px-2 font-mono text-xs text-slate-800 outline-none" aria-label={`修改 ${entry.name} 的值`} />
                          )
                        ) : <span className="break-all font-mono text-slate-600">{entry.value ?? '-'}</span>}
                        <span className="break-words text-slate-500">{formatConfigSource(entry.source)}</span>
                        <span className="text-slate-600">{entry.readOnly ? 'Yes' : 'No'}</span>
                        <span className="flex flex-wrap items-center gap-2">
                          {editingConfigName === entry.name ? (
                            <>
                              <button type="button" disabled={updatingConfigs} onClick={() => void applyConfigChanges(entry.name ?? '', editingConfigValue)} className="font-semibold text-primary disabled:opacity-50">保存</button>
                              <button type="button" onClick={() => setEditingConfigName(null)} className="text-slate-500">取消</button>
                            </>
                          ) : (
                            <>
                              <button type="button" disabled={Boolean(entry.readOnly) || updatingConfigs} onClick={() => { setEditingConfigName(entry.name ?? ''); setEditingConfigValue(entry.value ?? ''); }} className="font-semibold text-primary disabled:cursor-not-allowed disabled:text-slate-300">修改</button>
                              {entry.source === 'DYNAMIC_TOPIC_CONFIG' ? <Tooltip asChild content="删除 Topic 单独设置的值，恢复 Kafka 当前生效的继承值；如果集群设置了覆盖，则恢复为集群值。"><span className="inline-flex"><button type="button" disabled={updatingConfigs} onClick={() => void applyConfigChanges(entry.name ?? '')} className="text-amber-700 disabled:opacity-50">恢复默认值</button></span></Tooltip> : null}
                            </>
                          )}
                        </span>
                      </div>
                    ))
                  ) : (
                    <div className="px-5 py-12 text-center text-sm font-medium text-slate-400">
                      {(topic.configEntries?.length ?? 0) === 0
                        ? '暂无可读取的 Topic 配置。'
                        : '没有匹配的配置'}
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

export function TopicStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 border border-border-subtle bg-white px-3 py-2">
      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</div>
      <Tooltip asChild content={value}>
        <div className="mt-1 truncate text-sm font-semibold text-slate-800">{value}</div>
      </Tooltip>
    </div>
  );
}

function highlightJson(value: string, keyword: string) {
  const keywords = keyword.trim().split(/\s+/).filter(Boolean);
  if (keywords.length === 0) return value;
  const pattern = new RegExp(`(${keywords.map((item) => item.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return value.split(pattern).map((part, index) =>
    keywords.some((item) => part.toLowerCase() === item.toLowerCase()) ? (
      <mark key={index} className="rounded bg-yellow-300 px-0.5 text-slate-950">
        {part}
      </mark>
    ) : (
      part
    ),
  );
}
