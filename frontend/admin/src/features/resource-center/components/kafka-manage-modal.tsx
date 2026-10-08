'use client';

import { TablePagination } from '@/components/data-display/table-shell';
import { Button, Modal } from '@/components/ui';
import { ConnectionStatusBadge } from '@/features/resource-center/components/connection-status-badge';
import { connectionStatusLabel } from '@/features/resource-center/lib/resource-center-forms';
import { cn } from '@/lib/utils';
import {
  type KafkaBrokerResponse,
  type KafkaClusterResponse,
  type KafkaConsumerGroupResponse,
  type KafkaTopicResponse,
} from '@/shared/api';
import { RefreshCw, Search } from 'lucide-react';

import {
  KafkaBrokersTable,
  KafkaConsumersTable,
} from '@/features/resource-center/components/kafka-cluster-details';
import { InfoBlock } from '@/features/resource-center/components/kafka-metrics';
import { KafkaTopicsMasterDetail } from '@/features/resource-center/components/kafka-topic-details';
import { KafkaManageTab } from '@/features/resource-center/types/kafka-resources';

export function KafkaManageModal({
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
  onUpdateTopicConfigs,
  updatingTopicConfigs,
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
  onUpdateTopicConfigs: (topic: KafkaTopicResponse, configs: Record<string, string>) => Promise<void>;
  updatingTopicConfigs?: boolean;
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
  const activeFetching =
    activeTab === 'brokers' ? brokersFetching : activeTab === 'topics' ? topicsFetching : consumersFetching;

  return (
    <Modal
      bodyClassName="flex min-h-0 flex-col p-0"
      headerClassName="items-center px-4 py-2.5 sm:px-4"
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      open={Boolean(cluster)}
      showFooter={false}
      showSubmit={false}
      size="fullscreen"
      title={cluster?.clusterName ?? 'Kafka 集群详情'}
      titleExtra={<ConnectionStatusBadge status={connectionStatusLabel(cluster?.connectionStatus)} />}
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex shrink-0 flex-col gap-2 border-b border-border-subtle bg-slate-50 px-4 py-2 xl:flex-row xl:items-center xl:justify-between">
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
            {activeTab !== 'brokers' ? (
              <div className="relative w-full max-w-sm">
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
                  placeholder={
                    activeTab === 'topics'
                      ? '搜索 Topic、策略、保留时间'
                      : '搜索 Consumer Group、状态、Coordinator'
                  }
                  className="h-9 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-sm placeholder-slate-400 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
                />
              </div>
            ) : null}
          </div>
          <div className="flex min-w-0 items-center justify-end gap-2">
            <InfoBlock label="Bootstrap" value={cluster?.bootstrapServers} />
            <InfoBlock label="协议" value={cluster?.securityProtocol} />
            <Button size="sm" className="h-8" disabled={disabled || activeFetching} onClick={onRefresh}>
              <RefreshCw className={`h-3.5 w-3.5 ${activeFetching ? 'animate-spin' : ''}`} />
              刷新
            </Button>
            {activeTab === 'topics' ? (
              <Button
                size="sm"
                className="h-8"
                variant="primary"
                disabled={disabled || !cluster?.id}
                onClick={onCreateTopic}
              >
                创建 Topic
              </Button>
            ) : null}
          </div>
        </div>
        <div className={cn('min-h-0 flex-1', activeTab === 'topics' ? 'overflow-hidden' : 'overflow-y-auto')}>
          {activeTab === 'brokers' ? (
            <KafkaBrokersTable
              brokersFetching={brokersFetching}
              brokersLoaded={brokersLoaded}
              rows={brokerRows}
            />
          ) : activeTab === 'topics' ? (
            <KafkaTopicsMasterDetail
              clusterId={cluster?.id}
              cleanupPolicyFilter={cleanupPolicyFilter}
              cleanupPolicyOptions={cleanupPolicyOptions}
              disabled={disabled}
              onCloseDetail={onCloseTopicDetail}
              onCleanupPolicyFilterChange={onCleanupPolicyFilterChange}
              onDeleteTopic={onDeleteTopic}
              onPageChange={onPageChange}
              onPageSizeChange={onPageSizeChange}
              onViewTopic={onViewTopic}
              onUpdateTopicConfigs={onUpdateTopicConfigs}
              updatingTopicConfigs={updatingTopicConfigs}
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
          ) : (
            <KafkaConsumersTable
              consumersFetching={consumersFetching}
              consumersLoaded={consumersLoaded}
              rows={consumerRows}
              summary={consumerSummary}
            />
          )}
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
