'use client';

import { cn } from '@/lib/utils';
import { type KafkaBrokerResponse, type KafkaConsumerGroupResponse } from '@/shared/api';

import { MetricBlock, MetricGroup } from '@/features/resource-center/components/kafka-metrics';
import { TopicStat } from '@/features/resource-center/components/kafka-topic-details';
import {
  addNullable,
  formatBytes,
  formatNullable,
  formatNumber,
  formatPair,
  formatSegmentCount,
  formatSkew,
  skewClassName,
  subtractNullable,
} from '@/features/resource-center/lib/kafka-format';

export function KafkaBrokersTable({
  brokersFetching,
  brokersLoaded,
  rows,
}: {
  brokersFetching?: boolean;
  brokersLoaded?: boolean;
  rows: KafkaBrokerResponse[];
}) {
  const summary = rows[0];
  const clusterReplicaCount = addNullable(
    summary?.clusterInSyncReplicaCount,
    summary?.clusterOutOfSyncReplicaCount,
  );
  const clusterOfflinePartitionCount = subtractNullable(
    summary?.clusterPartitionCount,
    summary?.clusterOnlinePartitionCount,
  );
  const hasOfflinePartitions = Boolean(clusterOfflinePartitionCount && clusterOfflinePartitionCount > 0);
  const hasActiveController =
    summary?.clusterActiveControllerId !== undefined && summary?.clusterActiveControllerId !== null;
  const allReplicasInSync =
    clusterReplicaCount !== undefined && summary?.clusterInSyncReplicaCount === clusterReplicaCount;

  return (
    <div className="grid min-w-0 gap-4 bg-slate-50 p-4">
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <MetricGroup title="Uptime">
          <MetricBlock label="Broker Count" value={String(summary?.clusterBrokerCount ?? rows.length)} />
          <MetricBlock
            alert={!hasActiveController}
            label="Active Controller"
            value={
              hasActiveController
                ? formatNullable(summary?.clusterActiveControllerId)
                : 'No Active Controller'
            }
            valueTone={hasActiveController ? 'normal' : 'danger'}
          />
          <MetricBlock label="Version" value={summary?.clusterVersion || '-'} />
        </MetricGroup>
        <MetricGroup title="Partitions">
          <MetricBlock
            alert
            alertTone={hasOfflinePartitions ? 'danger' : 'success'}
            label="Online"
            value={formatPair(summary?.clusterOnlinePartitionCount, summary?.clusterPartitionCount)}
            valueTone={hasOfflinePartitions ? 'danger' : 'normal'}
          />
          <MetricBlock
            alert
            alertTone={summary?.clusterUnderReplicatedPartitionCount ? 'danger' : 'success'}
            label="URP"
            title="Under replicated partitions"
            value={formatNullable(summary?.clusterUnderReplicatedPartitionCount)}
            valueTone={summary?.clusterUnderReplicatedPartitionCount ? 'danger' : 'muted'}
          />
          <MetricBlock
            alert
            alertTone={allReplicasInSync ? 'success' : 'danger'}
            label="In Sync Replicas"
            value={formatPair(summary?.clusterInSyncReplicaCount, clusterReplicaCount)}
            valueTone={allReplicasInSync ? 'normal' : 'danger'}
          />
          <MetricBlock
            label="Out Of Sync Replicas"
            value={formatNullable(summary?.clusterOutOfSyncReplicaCount)}
          />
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
              <div className="px-5 py-12 text-center text-sm font-medium text-slate-400">
                正在读取 Kafka Brokers...
              </div>
            ) : rows.length > 0 ? (
              rows.map((broker) => (
                <div
                  key={broker.brokerId}
                  className="grid grid-cols-8 items-center gap-4 border-b border-border-subtle px-5 py-3 last:border-b-0 text-xs font-medium transition hover:bg-slate-50"
                >
                  <span className="min-w-0 font-bold text-slate-900">
                    {broker.brokerId}
                    {broker.controller ? (
                      <span className="ml-1 rounded-full border border-primary/20 bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary">
                        Controller
                      </span>
                    ) : null}
                  </span>
                  <span className="min-w-0 text-slate-600">
                    <span className="block">{formatBytes(broker.diskUsageBytes)}</span>
                    <span className="block text-[10px] font-semibold text-slate-400">
                      {formatSegmentCount(broker.segmentCount)}
                    </span>
                  </span>
                  <span className={skewClassName(broker.partitionSkewPercent)}>
                    {formatSkew(broker.partitionSkewPercent)}
                  </span>
                  <span className="text-slate-600">{broker.leaderCount ?? '-'}</span>
                  <span className={skewClassName(broker.leaderSkewPercent)}>
                    {formatSkew(broker.leaderSkewPercent)}
                  </span>
                  <span
                    className={
                      broker.onlinePartitionCount !== broker.partitionCount
                        ? 'text-red-600'
                        : 'text-slate-600'
                    }
                  >
                    {formatPair(broker.onlinePartitionCount, broker.partitionCount)}
                  </span>
                  <span className="text-slate-600">{broker.port ?? '-'}</span>
                  <span className="min-w-0 break-all text-slate-600">{broker.host}</span>
                </div>
              ))
            ) : (
              <div className="px-5 py-12 text-center text-sm font-medium text-slate-400">
                当前 Kafka 集群暂无 Broker 信息。
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function KafkaConsumersTable({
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
        <TopicStat label="Stable / Page" value={String(summary.activeTotal)} />
        <TopicStat label="Members / Page" value={formatNumber(summary.memberTotal)} />
        <TopicStat label="Lag / Page" value={formatNumber(summary.lagTotal)} />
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
              <div className="px-5 py-12 text-center text-sm font-medium text-slate-400">
                正在读取 Kafka Consumers...
              </div>
            ) : rows.length > 0 ? (
              rows.map((consumer) => (
                <div
                  key={consumer.groupId}
                  className="grid grid-cols-[minmax(0,1.5fr)_8rem_8rem_9rem_9rem_9rem] items-center gap-4 border-b border-border-subtle px-5 py-3 last:border-b-0 text-xs font-medium transition hover:bg-slate-50"
                >
                  <span className="min-w-0 break-words font-bold text-slate-900">{consumer.groupId}</span>
                  <span className="text-slate-600">{consumer.memberCount ?? 0}</span>
                  <span className="text-slate-600">{consumer.topicCount ?? 0}</span>
                  <span className={consumer.consumerLag ? 'font-semibold text-amber-700' : 'text-slate-600'}>
                    {formatNumber(consumer.consumerLag)}
                  </span>
                  <span className="text-slate-600">{formatNullable(consumer.coordinatorId)}</span>
                  <span>
                    <KafkaConsumerStateBadge state={consumer.state} />
                  </span>
                </div>
              ))
            ) : (
              <div className="px-5 py-12 text-center text-sm font-medium text-slate-400">
                当前 Kafka 集群暂无 Consumer Group。
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function KafkaConsumerStateBadge({ state }: { state?: string }) {
  const normalized = (state ?? '').toUpperCase();
  const active = normalized === 'STABLE';
  return (
    <span
      className={cn(
        'inline-flex h-6 items-center border px-2 text-xs font-bold',
        active
          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
          : 'border-slate-200 bg-slate-100 text-slate-600',
      )}
    >
      {state || '-'}
    </span>
  );
}
