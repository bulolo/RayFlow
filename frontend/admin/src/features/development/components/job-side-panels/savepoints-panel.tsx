'use client';

import { Camera, Loader2, Play, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import {
  startFlinkJob,
  type FlinkJobResponse,
  useGetFlinkCheckpoints,
  useListFlinkSavepoints,
} from '@/shared/api';
import { Button } from '@/components/ui';
import { FlinkJobIdLink } from '@/components/data-display/flink-job-id-link';
import { getJobStatusMeta, Badge, InfoRow } from '@/features/development/components/job-editor-shared';
import { useAuthStore } from '@/stores/auth-store';
import { isK8sApplicationJob } from '@/features/development/lib/execution-mode';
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

export function SavepointsPanel({
  clusterAddress,
  isRunning,
  job,
  onStarted,
  onTrigger,
}: {
  clusterAddress?: string;
  isRunning: boolean;
  job: FlinkJobResponse | null;
  onStarted?: () => void | Promise<void>;
  onTrigger: () => void;
}) {
  const [activeSnapshotTab, setActiveSnapshotTab] = useState<'checkpoints' | 'savepoints'>('checkpoints');
  const [startingRestorePath, setStartingRestorePath] = useState<string | null>(null);
  const statusMeta = getJobStatusMeta(job?.status);
  const isK8sApplication = isK8sApplicationJob(job);
  const hasToken = useAuthStore((state) => state.authenticated);
  const savepoints = useListFlinkSavepoints(job?.id ?? 0, {
    query: {
      enabled: hasToken && Boolean(job?.id),
      refetchOnMount: 'always',
    },
  });
  const checkpoints = useGetFlinkCheckpoints(job?.id ?? 0, {
    query: {
      enabled: hasToken && Boolean(job?.id && (job?.flinkJobId || job?.k8sDeploymentName)),
      refetchOnMount: 'always',
      retry: false,
    },
  });
  const savepointRows = savepoints.data ?? [];
  const checkpointCounts = checkpoints.data?.counts as Record<string, unknown> | undefined;
  const checkpointLatest = checkpoints.data?.latest as Record<string, unknown> | undefined;
  const latestCompleted = checkpointLatest?.completed as Record<string, unknown> | undefined;
  const latestRestored = checkpointLatest?.restored as Record<string, unknown> | undefined;
  const latestRestorePath = readText(latestRestored, 'external_path');
  const checkpointHistory = checkpoints.data?.history ?? [];
  const flinkJobIdNode = <FlinkJobIdLink address={clusterAddress} job={job} />;
  const restoreStartBlocked = isRunning || job?.status?.toUpperCase() === 'SUBMITTING';

  async function startFromSnapshot(restorePath: string, snapshotType: 'Checkpoint' | 'Savepoint') {
    if (!job?.id || !restorePath) return;
    setStartingRestorePath(restorePath);
    try {
      await startFlinkJob(job.id, { savepointPath: restorePath });
      toast.success(`作业「${job.jobName ?? job.id}」已从 ${snapshotType} 启动`);
      await onStarted?.();
    } catch (error) {
      toast.error(getErrorMessage(error, `从 ${snapshotType} 启动作业失败`));
    } finally {
      setStartingRestorePath(null);
    }
  }

  return (
    <div className="rounded-xl border border-border-subtle bg-white p-5 shadow-card">
      <div className="flex items-start justify-between gap-3 border-b border-border-subtle pb-3">
        <div>
          <div className="text-xs font-bold text-muted-foreground">状态快照</div>
          <div className="mt-1 text-[11px] font-medium text-slate-400">查看 Checkpoint 运行记录，或管理 Savepoint 恢复点。</div>
        </div>
        <div className="flex shrink-0 rounded-lg border border-border bg-slate-50 p-0.5 text-[11px] font-bold">
          {[
            ['checkpoints', 'Checkpoint'],
            ['savepoints', 'Savepoint'],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveSnapshotTab(key as 'checkpoints' | 'savepoints')}
              className={`rounded-md px-2.5 py-1 transition ${activeSnapshotTab === key ? 'bg-white text-slate-900 shadow-sm' : 'text-muted-foreground hover:text-slate-700'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-3 space-y-1 text-xs font-medium text-muted-foreground">
        <InfoRow label="Flink Job ID" value={flinkJobIdNode} />
        {isK8sApplication ? <InfoRow label="K8s Application" value={job?.k8sDeploymentName || '-'} /> : null}
        <InfoRow label="当前状态" value={statusMeta?.label || '-'} />
        {activeSnapshotTab === 'savepoints' ? <InfoRow label="恢复方式" value="启动时选择，或从记录直接启动" /> : null}
      </div>
      {activeSnapshotTab === 'checkpoints' ? (
        <div className="mt-5 border-t border-border-subtle pt-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-muted-foreground">Checkpoint 记录</div>
              <div className="mt-0.5 text-[11px] font-medium text-slate-400">自动快照的状态、耗时、大小和外部路径。</div>
            </div>
            <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => void checkpoints.refetch()} disabled={!(job?.flinkJobId || job?.k8sDeploymentName) || checkpoints.isFetching}>
              <RefreshCw className={`h-3.5 w-3.5 ${checkpoints.isFetching ? 'animate-spin [animation-duration:1.8s]' : ''}`} />
              刷新
            </Button>
          </div>
          {!(job?.flinkJobId || job?.k8sDeploymentName) ? (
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
                  ['成功', readNumber(checkpointCounts, 'completed')],
                  ['失败', readNumber(checkpointCounts, 'failed')],
                  ['进行中', readNumber(checkpointCounts, 'in_progress')],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-lg border border-border bg-slate-50 px-2 py-2">
                    <div className="text-base font-bold text-slate-800">{value}</div>
                    <div className="text-[10px] font-semibold text-muted-foreground">{label}</div>
                  </div>
                ))}
              </div>
              <div className="rounded-lg border border-border bg-slate-50 px-3 py-2 text-xs text-muted-foreground">
                <InfoRow label="最近成功" value={`#${readText(latestCompleted, 'id')} · ${formatEpochMillis(latestCompleted?.trigger_timestamp)}`} />
                <InfoRow label="本次恢复来源" value={latestRestorePath === '-' ? '未从状态恢复' : latestRestorePath} />
              </div>
              {checkpointHistory.length ? (
                <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {checkpointHistory.map((item, index) => {
                    const status = String(item.status ?? '-');
                    const externalPath = readText(item, 'external_path');
                    const pathOrFailure = externalPath !== '-' ? externalPath : readText(item, 'failure_msg');
                    const restorePath = resolveCheckpointRestorePath(item);
                    return (
                      <div key={`${String(item.id ?? 'checkpoint')}-${index}`} className="rounded-lg border border-border bg-white p-3 text-xs shadow-sm">
                        <div className="mb-2 flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="font-mono font-bold text-slate-700">#{String(item.id ?? '-')}</span>
                            <Badge tone={checkpointStatusTone(status)}>{status}</Badge>
                          </div>
                          <span className="shrink-0 text-[11px] font-medium text-muted-foreground">{formatEpochMillis(item.trigger_timestamp)}</span>
                        </div>
                        <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-muted-foreground">
                          <InfoRow label="耗时" value={formatMillis(item.end_to_end_duration)} />
                          <InfoRow label="大小" value={formatBytes(resolveCheckpointSize(item))} />
                        </div>
                        <div className="mt-2 rounded-md bg-slate-50 px-2.5 py-2">
                          <div className="text-[10px] font-bold text-slate-400">{externalPath !== '-' ? '外部路径' : '失败原因'}</div>
                          <div className="mt-1 max-h-16 overflow-auto break-all font-mono text-[10px] leading-4 text-slate-600">{pathOrFailure}</div>
                        </div>
                        {restorePath ? (
                          <div className="mt-2 flex items-center justify-between gap-2">
                            <Badge tone="success">可用于恢复</Badge>
                            <Button
                              type="button"
                              size="sm"
                              className="h-7 px-2 text-[11px]"
                              disabled={restoreStartBlocked || startingRestorePath !== null}
                              onClick={() => void startFromSnapshot(restorePath, 'Checkpoint')}
                              title={restoreStartBlocked ? '请等待当前运行实例停止或提交完成' : '从此 Checkpoint 启动最新发布版本'}
                            >
                              {startingRestorePath === restorePath
                                ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                : <Play className="h-3.5 w-3.5" />}
                              从此启动
                            </Button>
                          </div>
                        ) : null}
                      </div>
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
        <>
          <Button onClick={onTrigger} disabled={!job || !isRunning} variant="primary" className="mt-4 flex w-full items-center justify-center gap-1.5">
            <Camera className="h-3.5 w-3.5" />
            触发 Savepoint
          </Button>
          {!isRunning ? <div className="mt-3 text-center text-xs font-medium text-muted-foreground">只有运行中的作业可以触发 Savepoint。</div> : null}
          <div className="mt-5 border-t border-border-subtle pt-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-muted-foreground">Savepoint 记录</div>
                <div className="mt-0.5 text-[11px] font-medium text-slate-400">已完成的记录可直接用于本次恢复启动，不会修改作业配置。</div>
              </div>
              <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => void savepoints.refetch()} disabled={!job?.id || savepoints.isFetching}>
                <RefreshCw className={`h-3.5 w-3.5 ${savepoints.isFetching ? 'animate-spin [animation-duration:1.8s]' : ''}`} />
                刷新
              </Button>
            </div>
            {savepoints.isLoading ? (
              <div className="space-y-2">
                {Array.from({ length: 3 }).map((_, index) => (
                  <div key={index} className="h-16 animate-pulse rounded-lg border border-border bg-slate-50" />
                ))}
              </div>
            ) : savepointRows.length ? (
              <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                {savepointRows.map((row) => {
                  const restorePath = resolveSavepointRestorePath(row);
                  return (
                    <div key={row.id ?? row.requestId ?? row.createdAt} className="rounded-lg border border-border bg-white p-3 text-xs shadow-sm">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="font-mono font-bold text-slate-700">#{row.id ?? '-'}</span>
                          <Badge tone={row.status?.toUpperCase() === 'COMPLETED' ? 'success' : row.status?.toUpperCase() === 'FAILED' ? 'danger' : 'warning'}>
                            {row.status || 'TRIGGERED'}
                          </Badge>
                        </div>
                        <span className="shrink-0 text-[11px] font-medium text-muted-foreground">{formatDateTime(row.createdAt)}</span>
                      </div>
                      <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-muted-foreground">
                        <InfoRow label="Request ID" value={row.requestId || '-'} />
                        <InfoRow label="停止作业" value={row.cancelJob ? '是' : '否'} />
                      </div>
                      <div className="mt-2 rounded-md bg-slate-50 px-2.5 py-2">
                        <div className="text-[10px] font-bold text-slate-400">保存位置</div>
                        <div className="mt-1 max-h-16 overflow-auto break-all font-mono text-[10px] leading-4 text-slate-600">{restorePath || '-'}</div>
                      </div>
                      {restorePath ? (
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <Badge tone="success">可用于恢复</Badge>
                          <Button
                            type="button"
                            size="sm"
                            className="h-7 px-2 text-[11px]"
                            disabled={restoreStartBlocked || startingRestorePath !== null}
                            onClick={() => void startFromSnapshot(restorePath, 'Savepoint')}
                            title={restoreStartBlocked ? '请等待当前运行实例停止或提交完成' : '从此 Savepoint 启动最新发布版本'}
                          >
                            {startingRestorePath === restorePath
                              ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              : <Play className="h-3.5 w-3.5" />}
                            从此启动
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-border bg-zinc-50 px-3 py-5 text-center text-xs font-semibold text-muted-foreground">
                暂无 Savepoint 记录。运行中的作业触发后会在这里出现。
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
