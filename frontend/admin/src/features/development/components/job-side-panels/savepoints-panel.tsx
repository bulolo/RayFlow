'use client';

import { Camera, Database, Loader2, Play, RefreshCw } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { toast } from '@/lib/toast';
import {
  startJob,
  startJobAsync,
  type JobResponse,
  useGetFlinkCheckpoints,
  useListFlinkSavepoints,
} from '@/shared/api';
import { Button, Tooltip } from '@/components/ui';
import { FlinkJobIdLink } from '@/components/data-display/flink-job-id-link';
import { getJobStatusMeta, Badge, InfoRow } from '@/features/development/components/job-editor-shared';
import { useAuthStore } from '@/stores/auth-store';
import { isK8sApplicationJob, isK8sSessionJob } from '@/features/development/lib/execution-mode';
import { getErrorMessage } from '@/lib/error-message';
import { checkpointStatusTone, formatBytes, formatDateTime, formatEpochMillis, formatMillis, readNumber, readText } from './shared';

export function resolveSavepointRestorePath(row: { location?: string; status?: string }) {
  return row.status?.toUpperCase() === 'COMPLETED' ? row.location || '' : '';
}

export function resolveCheckpointRestorePath(row: Record<string, unknown>) {
  const path = row.external_path;
  return String(row.status ?? '').toUpperCase() === 'COMPLETED' && typeof path === 'string'
    ? path.trim()
    : '';
}

export function resolveCheckpointSize(row: Record<string, unknown>) {
  const sizes = [row.state_size, row.checkpointed_size]
    .filter((value) => value !== undefined && value !== null && value !== '')
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value) && value >= 0);
  return sizes.length ? Math.max(...sizes) : undefined;
}

function SnapshotRecordCard({
  id,
  status,
  statusTone,
  persisted,
  timestamp,
  metrics,
  pathLabel,
  pathValue,
  restorePath,
  restoreStartBlocked,
  startingRestorePath,
  onStart,
}: {
  id: ReactNode;
  status: string;
  statusTone: 'success' | 'danger' | 'warning' | 'neutral';
  persisted?: boolean;
  timestamp: string;
  metrics: Array<{ label: string; value: ReactNode }>;
  pathLabel: string;
  pathValue: string;
  restorePath?: string;
  restoreStartBlocked: boolean;
  startingRestorePath: string | null;
  onStart?: () => void;
}) {
  return (
    <article className="rounded-lg border border-border bg-white p-2.5 shadow-sm transition hover:border-slate-300">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="font-mono text-xs font-bold text-slate-800">#{id}</span>
          <Badge tone={statusTone}>{status}</Badge>
          {persisted ? (
            <Tooltip asChild content="Checkpoint 元数据已落库">
              <span className="inline-flex items-center text-emerald-600" aria-label="Checkpoint 元数据已落库">
                <Database className="h-3.5 w-3.5" />
              </span>
            </Tooltip>
          ) : null}
        </div>
        <time className="shrink-0 text-[10px] font-medium text-slate-500">{timestamp}</time>
      </div>
      <dl className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
        {metrics.map((metric) => (
          <div key={metric.label} className="flex min-w-0 items-center gap-1">
            <dt className="shrink-0 font-medium text-slate-400">{metric.label}</dt>
            <dd className="line-clamp-1 break-all font-semibold text-slate-700">{metric.value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-1.5 rounded bg-slate-50 px-2 py-1.5">
        <span className="mr-1.5 text-[10px] font-bold text-slate-400">{pathLabel}</span>
        <span className="line-clamp-2 break-all font-mono text-[10px] leading-4 text-slate-600">{pathValue}</span>
      </div>
      {restorePath && onStart ? (
        <div className="mt-1.5 flex items-center justify-end gap-2">
          <Button
            type="button"
            size="sm"
            className="h-6 px-2 text-[10px]"
            disabled={restoreStartBlocked || startingRestorePath !== null}
            onClick={onStart}
            title={restoreStartBlocked ? '请等待当前运行实例停止或提交完成' : '从此状态快照启动最新发布版本'}
          >
            {startingRestorePath === restorePath
              ? <Loader2 className="h-3 w-3 animate-spin" />
              : <Play className="h-3 w-3" />}
            从此启动
          </Button>
        </div>
      ) : null}
    </article>
  );
}

export function SavepointsPanel({
  clusterAddress,
  isRunning,
  job,
  onStarted,
  onTrigger,
}: {
  clusterAddress?: string;
  isRunning: boolean;
  job: JobResponse | null;
  onStarted?: () => void | Promise<void>;
  onTrigger: () => void;
}) {
  const [activeSnapshotTab, setActiveSnapshotTab] = useState<'checkpoints' | 'savepoints'>('checkpoints');
  const [startingRestorePath, setStartingRestorePath] = useState<string | null>(null);
  const statusMeta = getJobStatusMeta(job?.status);
  const isK8sApplication = isK8sApplicationJob(job);
  const hasRuntimeReference = Boolean(job?.flinkJobId || job?.k8sDeploymentName || job?.currentExecutionId);
  const hasToken = useAuthStore((state) => state.authenticated);
  const savepoints = useListFlinkSavepoints(job?.id ?? 0, {
    query: {
      enabled: hasToken && Boolean(job?.id),
      refetchOnMount: 'always',
    },
  });
  const checkpoints = useGetFlinkCheckpoints(job?.id ?? 0, {
    query: {
      enabled: hasToken && Boolean(job?.id && hasRuntimeReference),
      refetchOnMount: 'always',
      refetchInterval: hasRuntimeReference ? 10_000 : false,
      refetchIntervalInBackground: false,
      retry: false,
    },
  });
  const savepointRows = savepoints.data ?? [];
  const checkpointCounts = checkpoints.data?.counts as Record<string, unknown> | undefined;
  const checkpointLatest = checkpoints.data?.latest as Record<string, unknown> | undefined;
  const latestCompleted = checkpointLatest?.completed as Record<string, unknown> | undefined;
  const latestRestored = checkpointLatest?.restored as Record<string, unknown> | undefined;
  const latestRestorePath = readText(latestRestored, 'external_path');
  const latestCompletedId = readText(latestCompleted, 'id');
  const latestCompletedText = latestCompletedId === '-'
    ? '-'
    : `#${latestCompletedId} · ${formatEpochMillis(latestCompleted?.trigger_timestamp)}`;
  const checkpointHistory = checkpoints.data?.history ?? [];
  const flinkJobIdNode = <FlinkJobIdLink address={clusterAddress} job={job} />;
  const restoreStartBlocked = isRunning || job?.status?.toUpperCase() === 'SUBMITTING';

  async function startFromSnapshot(restorePath: string, snapshotType: 'Checkpoint' | 'Savepoint') {
    if (!job?.id || !restorePath) return;
    setStartingRestorePath(restorePath);
    try {
      if (isK8sSessionJob(job)) {
        const execution = await startJobAsync(job.id, { savepointPath: restorePath });
        toast.success(`作业「${job.jobName ?? job.id}」已提交`, {
          description: `执行记录 #${execution.id} 正在后台从 ${snapshotType} 启动。`,
        });
      } else {
        await startJob(job.id, { savepointPath: restorePath });
        toast.success(`作业「${job.jobName ?? job.id}」已从 ${snapshotType} 启动`);
      }
      await onStarted?.();
    } catch (error) {
      toast.error(getErrorMessage(error, `从 ${snapshotType} 启动作业失败`));
    } finally {
      setStartingRestorePath(null);
    }
  }

  return (
    <div className="rounded-xl border border-border-subtle bg-white p-5 shadow-card">
      <div className="border-b border-border-subtle pb-3">
        <div>
          <div className="text-xs font-bold text-muted-foreground">状态快照</div>
          <div className="mt-1 text-[11px] font-medium text-slate-400">查看 Checkpoint 运行记录，或管理 Savepoint 恢复点。</div>
        </div>
      </div>
      <div className="mt-3 space-y-1 text-xs font-medium text-muted-foreground">
        <InfoRow label="Flink Job ID" value={flinkJobIdNode} />
        {isK8sApplication ? <InfoRow label="K8s Application" value={job?.k8sDeploymentName || '-'} /> : null}
        <InfoRow label="当前状态" value={statusMeta?.label || '-'} />
      </div>
      <div className="mt-4 grid grid-cols-2 rounded-lg border border-border bg-slate-100 p-1 text-xs font-bold">
        {[
          ['checkpoints', 'Checkpoint'],
          ['savepoints', 'Savepoint'],
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setActiveSnapshotTab(key as 'checkpoints' | 'savepoints')}
            className={`rounded-md px-3 py-1.5 transition ${activeSnapshotTab === key ? 'bg-white text-slate-900 shadow-sm' : 'text-muted-foreground hover:text-slate-700'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {activeSnapshotTab === 'checkpoints' ? (
        <div className="mt-4">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-muted-foreground">Checkpoint 记录</div>
                  <div className="mt-0.5 text-[11px] font-medium text-slate-400">自动快照的状态、耗时、大小和外部路径；平台当前保留 {checkpointHistory.length} 条记录。</div>
            </div>
            <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => void checkpoints.refetch()} disabled={!hasRuntimeReference || checkpoints.isFetching}>
              <RefreshCw className={`h-3.5 w-3.5 ${checkpoints.isFetching ? 'animate-spin [animation-duration:1.8s]' : ''}`} />
              刷新
            </Button>
          </div>
          {!hasRuntimeReference ? (
            <div className="rounded-lg border border-dashed border-border bg-zinc-50 px-3 py-5 text-center text-xs font-semibold text-muted-foreground">
              作业尚未提交到 Flink，暂无 Checkpoint 状态。
            </div>
          ) : checkpoints.isLoading ? (
            <div className="space-y-2">
              {Array.from({ length: 3 }).map((_, index) => (
                <div key={index} className="h-24 animate-pulse rounded-lg border border-border bg-slate-50" />
              ))}
            </div>
          ) : checkpoints.isError ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-4 text-xs font-semibold text-amber-700">
              无法读取 Flink Checkpoint 状态。作业可能已结束，或 Flink Runtime 不再保留该 Job ID。
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2 text-center">
                {[
                  ['累计成功', readNumber(checkpointCounts, 'completed')],
                  ['累计失败', readNumber(checkpointCounts, 'failed')],
                  ['进行中', readNumber(checkpointCounts, 'in_progress')],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-lg border border-border bg-slate-50 px-2 py-2">
                    <div className="text-base font-bold text-slate-800">{value}</div>
                    <div className="text-[10px] font-semibold text-muted-foreground">{label}</div>
                  </div>
                ))}
              </div>
              <div className="rounded-lg border border-border bg-slate-50 px-3 py-2 text-xs text-muted-foreground">
                <InfoRow label="最近成功" value={latestCompletedText} />
                <InfoRow label="本次恢复来源" value={latestRestorePath === '-' ? '未从状态恢复' : latestRestorePath} />
              </div>
              {checkpointHistory.length ? (
                <div className="space-y-2">
                  {checkpointHistory.map((item, index) => {
                    const status = String(item.status ?? '-');
                    const externalPath = readText(item, 'external_path');
                    const pathOrFailure = externalPath !== '-' ? externalPath : readText(item, 'failure_msg');
                    const restorePath = resolveCheckpointRestorePath(item);
                    return (
                      <SnapshotRecordCard
                        key={`${String(item.id ?? 'checkpoint')}-${index}`}
                        id={String(item.id ?? '-')}
                        status={status}
                        statusTone={checkpointStatusTone(status)}
                        persisted={Boolean(item.platform_persisted)}
                        timestamp={formatEpochMillis(item.trigger_timestamp)}
                        metrics={[
                          { label: '耗时', value: formatMillis(item.end_to_end_duration) },
                          { label: '大小', value: formatBytes(resolveCheckpointSize(item)) },
                        ]}
                        pathLabel={externalPath !== '-' ? '外部路径' : '失败原因'}
                        pathValue={pathOrFailure}
                        restorePath={restorePath}
                        restoreStartBlocked={restoreStartBlocked}
                        startingRestorePath={startingRestorePath}
                        onStart={restorePath ? () => void startFromSnapshot(restorePath, 'Checkpoint') : undefined}
                      />
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-border bg-zinc-50 px-3 py-5 text-center text-xs font-semibold text-muted-foreground">
                  暂无 Checkpoint 历史记录。
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="mt-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-muted-foreground">Savepoint 记录</div>
                <div className="mt-0.5 text-[11px] font-medium text-slate-400">已完成的记录可直接用于本次恢复启动，不会修改作业配置。</div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  className="h-7 px-2 text-[11px]"
                  onClick={onTrigger}
                  disabled={!job || !isRunning}
                  title={!isRunning ? '只有运行中的作业可以触发 Savepoint' : '触发 Savepoint'}
                >
                  <Camera className="h-3.5 w-3.5" />
                  触发
                </Button>
                <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-[11px]" onClick={() => void savepoints.refetch()} disabled={!job?.id || savepoints.isFetching}>
                  <RefreshCw className={`h-3.5 w-3.5 ${savepoints.isFetching ? 'animate-spin [animation-duration:1.8s]' : ''}`} />
                  刷新
                </Button>
              </div>
            </div>
            {savepoints.isLoading ? (
              <div className="space-y-2">
                {Array.from({ length: 3 }).map((_, index) => (
                  <div key={index} className="h-16 animate-pulse rounded-lg border border-border bg-slate-50" />
                ))}
              </div>
            ) : savepointRows.length ? (
              <div className="space-y-2">
                {savepointRows.map((row) => {
                  const restorePath = resolveSavepointRestorePath(row);
                  return (
                    <SnapshotRecordCard
                      key={row.id ?? row.requestId ?? row.createdAt}
                      id={row.id ?? '-'}
                      status={row.status || 'TRIGGERED'}
                      statusTone={row.status?.toUpperCase() === 'COMPLETED' ? 'success' : row.status?.toUpperCase() === 'FAILED' ? 'danger' : 'warning'}
                      timestamp={formatDateTime(row.createdAt)}
                      metrics={[
                        { label: 'Request ID', value: row.requestId || '-' },
                        { label: '停止作业', value: row.cancelJob ? '是' : '否' },
                      ]}
                      pathLabel="保存位置"
                      pathValue={restorePath || '-'}
                      restorePath={restorePath}
                      restoreStartBlocked={restoreStartBlocked}
                      startingRestorePath={startingRestorePath}
                      onStart={restorePath ? () => void startFromSnapshot(restorePath, 'Savepoint') : undefined}
                    />
                  );
                })}
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-border bg-zinc-50 px-3 py-5 text-center text-xs font-semibold text-muted-foreground">
                暂无 Savepoint 记录。运行中的作业触发后会在这里出现。
              </div>
            )}
        </div>
      )}
    </div>
  );
}
