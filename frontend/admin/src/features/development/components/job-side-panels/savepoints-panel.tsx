'use client';

import { Camera, Loader2, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import {
  type FlinkJobResponse,
  useGetFlinkCheckpoints,
  useListFlinkSavepoints,
} from '@/shared/api';
import { Button } from '@/components/ui';
import { getFlinkUiUrl } from '@/features/development/lib/flink-ui';
import { getJobStatusMeta, Badge, InfoRow } from '@/features/development/components/job-editor-shared';
import { useAuthStore } from '@/stores/auth-store';
import { isK8sApplicationJob } from '@/features/development/lib/execution-mode';
import { checkpointStatusTone, formatBytes, formatDateTime, formatEpochMillis, formatMillis, readNumber, readText } from './shared';

export function SavepointsPanel({
  clusterAddress,
  isRunning,
  job,
  onSelectRestorePoint,
  onTrigger,
}: {
  clusterAddress?: string;
  isRunning: boolean;
  job: FlinkJobResponse | null;
  onSelectRestorePoint: (path: string) => Promise<void> | void;
  onTrigger: () => void;
}) {
  const [activeSnapshotTab, setActiveSnapshotTab] = useState<'checkpoints' | 'savepoints'>('checkpoints');
  const [savingRestorePath, setSavingRestorePath] = useState<string | null>(null);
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
  const latestFailed = checkpointLatest?.failed as Record<string, unknown> | undefined;
  const latestRestored = checkpointLatest?.restored as Record<string, unknown> | undefined;
  const checkpointHistory = checkpoints.data?.history ?? [];
  const flinkJobIdNode = job?.flinkJobId ? (
    job.id ? (
      <a href={getFlinkUiUrl(clusterAddress || '', job)} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary hover:underline">
        {job.flinkJobId}
      </a>
    ) : (
      job.flinkJobId
    )
  ) : (
    '-'
  );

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
        {activeSnapshotTab === 'savepoints' ? (
          <InfoRow
            label="已选恢复点"
            value={job?.savepointPath ? (
              <span className="inline-flex items-center gap-2">
                <span>{job.savepointPath}</span>
                <button
                  type="button"
                  className="shrink-0 rounded-md bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-500 transition hover:bg-rose-50 hover:text-rose-600"
                  onClick={async () => {
                    setSavingRestorePath('__clear__');
                    try {
                      await onSelectRestorePoint('');
                    } finally {
                      setSavingRestorePath(null);
                    }
                  }}
                  disabled={savingRestorePath === '__clear__'}
                >
                  清空
                </button>
              </span>
            ) : '-'}
          />
        ) : null}
      </div>
      {activeSnapshotTab === 'checkpoints' ? (
        <div className="mt-4 rounded-lg border border-border bg-zinc-50 p-3">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-muted-foreground">Checkpoint 记录</div>
              <div className="mt-0.5 text-[11px] font-medium text-slate-400">自动 checkpoint 的最近历史、状态、耗时和外部路径。</div>
            </div>
            <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => void checkpoints.refetch()} disabled={!(job?.flinkJobId || job?.k8sDeploymentName) || checkpoints.isFetching}>
              <RefreshCw className={`h-3.5 w-3.5 ${checkpoints.isFetching ? 'animate-spin [animation-duration:1.8s]' : ''}`} />
              刷新
            </Button>
          </div>
          {!(job?.flinkJobId || job?.k8sDeploymentName) ? (
            <div className="rounded-md border border-dashed border-border bg-white px-3 py-3 text-center text-xs font-semibold text-muted-foreground">
              作业尚未提交到 Flink，暂无 Checkpoint 状态。
            </div>
          ) : checkpoints.isLoading ? (
            <div className="space-y-2">
              <div className="h-16 animate-pulse rounded-md bg-white" />
              <div className="h-48 animate-pulse rounded-md bg-white" />
            </div>
          ) : checkpoints.isError ? (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-3 text-xs font-semibold text-amber-700">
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
                  <div key={label} className="rounded-md bg-white px-2 py-2">
                    <div className="text-base font-bold text-slate-800">{value}</div>
                    <div className="text-[10px] font-semibold text-muted-foreground">{label}</div>
                  </div>
                ))}
              </div>
              <div className="rounded-md bg-white px-3 py-2 text-xs text-muted-foreground">
                <InfoRow label="最近成功" value={`#${readText(latestCompleted, 'id')} · ${formatEpochMillis(latestCompleted?.trigger_timestamp)}`} />
                <InfoRow label="最近成功路径" value={readText(latestCompleted, 'external_path')} />
                <InfoRow label="最近失败" value={`#${readText(latestFailed, 'id')} · ${formatEpochMillis(latestFailed?.trigger_timestamp)}`} />
                <InfoRow label="最近恢复路径" value={readText(latestRestored, 'external_path')} />
              </div>
              {checkpointHistory.length ? (
                <div className="max-h-[calc(100vh-22rem)] overflow-auto rounded-lg border border-border bg-white">
                  <table className="min-w-full text-left text-[11px]">
                    <thead className="sticky top-0 z-10 bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2">ID</th>
                        <th className="px-3 py-2">状态</th>
                        <th className="px-3 py-2">触发时间</th>
                        <th className="px-3 py-2">耗时</th>
                        <th className="px-3 py-2">大小</th>
                        <th className="px-3 py-2">外部路径 / 失败原因</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {checkpointHistory.map((item, index) => {
                        const status = String(item.status ?? '-');
                        const pathOrFailure = readText(item, 'external_path') !== '-'
                          ? readText(item, 'external_path')
                          : readText(item, 'failure_msg');
                        return (
                          <tr key={`${String(item.id ?? 'checkpoint')}-${index}`} className="align-top hover:bg-slate-50/70">
                            <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold text-slate-700">#{String(item.id ?? '-')}</td>
                            <td className="whitespace-nowrap px-3 py-2"><Badge tone={checkpointStatusTone(status)}>{status}</Badge></td>
                            <td className="whitespace-nowrap px-3 py-2 font-medium text-slate-600">{formatEpochMillis(item.trigger_timestamp)}</td>
                            <td className="whitespace-nowrap px-3 py-2 font-medium text-slate-600">{formatMillis(item.end_to_end_duration)}</td>
                            <td className="whitespace-nowrap px-3 py-2 font-medium text-slate-600">{formatBytes(item.state_size)}</td>
                            <td className="max-w-[18rem] px-3 py-2 font-mono text-[10px] leading-4 text-slate-500">
                              <div className="max-h-16 overflow-auto break-all">{pathOrFailure}</div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-border bg-white px-3 py-5 text-center text-xs font-semibold text-muted-foreground">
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
                <div className="mt-0.5 text-[11px] font-medium text-slate-400">点击记录中的恢复按钮，会保存为该作业下次启动使用的恢复点。</div>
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
                  const restorePath = row.location || row.targetDirectory || '';
                  return (
                    <div key={row.id ?? row.requestId ?? row.createdAt} className="rounded-lg border border-border bg-white p-3 text-xs shadow-sm">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-700">{row.status || 'TRIGGERED'}</span>
                        <span className="shrink-0 text-[11px] font-medium text-muted-foreground">{formatDateTime(row.createdAt)}</span>
                      </div>
                      <div className="space-y-1 text-muted-foreground">
                        <InfoRow label="位置" value={restorePath || '-'} />
                        <InfoRow label="Request ID" value={row.requestId || '-'} />
                        <InfoRow label="停止作业" value={row.cancelJob ? '是' : '否'} />
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        {job?.savepointPath && restorePath === job.savepointPath ? (
                          <Badge tone="success">当前恢复点</Badge>
                        ) : <span />}
                        <Button
                          type="button"
                          size="sm"
                          variant={restorePath && restorePath === job?.savepointPath ? 'ghost' : 'primary'}
                          className="h-7 px-2 text-xs"
                          disabled={!restorePath || savingRestorePath === restorePath}
                          onClick={async () => {
                            if (!restorePath) return;
                            setSavingRestorePath(restorePath);
                            try {
                              await onSelectRestorePoint(restorePath);
                            } finally {
                              setSavingRestorePath(null);
                            }
                          }}
                        >
                          {savingRestorePath === restorePath ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                          {restorePath === job?.savepointPath ? '已选中' : '从此恢复'}
                        </Button>
                      </div>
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
