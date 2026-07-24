'use client';

import { Tooltip } from '@/components/ui';
import { FileSearch, Maximize2, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { type FlinkJobResponse, useListFlinkJobExecutions } from '@/shared/api';
import { Button } from '@/components/ui';
import {
  formatExecutionDuration,
  isActiveExecutionStatus,
  parseExecutionRuntimeSummary,
} from '@/features/development/lib/job-executions';
import { getJobStatusMeta, Badge } from '@/features/development/components/job-editor-shared';
import { useAuthStore } from '@/stores/auth-store';
import { statusTone } from '@/shared/ui/status-tone';
import { K8sDiagnosticsModal } from '@/features/development/components/k8s-diagnostics-modal';
import { ExecutionLogModal } from '@/features/development/components/execution-log-modal';
import { isK8sApplicationJob } from '@/features/development/lib/execution-mode';
import { FlinkJobIdLink } from '@/components/data-display/flink-job-id-link';
import { formatActorName, formatDateTime } from './shared';

export function HistoryPanel({ job }: { job: FlinkJobResponse | null }) {
  const hasToken = useAuthStore((state) => state.authenticated);
  const [logRowId, setLogRowId] = useState<number | null>(null);
  const [diagnosticsRowId, setDiagnosticsRowId] = useState<number | null>(null);
  const [syncingVisible, setSyncingVisible] = useState(false);
  const mountedRef = useRef(false);
  const executions = useListFlinkJobExecutions(job?.id ?? 0, {
    query: {
      enabled: hasToken && Boolean(job?.id),
      refetchInterval: (query) => {
        const data = query.state.data as Array<{ status?: string }> | undefined;
        return job?.status === 'RUNNING' || data?.some((row) => isActiveExecutionStatus(row.status)) ? 3000 : false;
      },
      refetchOnMount: 'always',
    },
  });
  const rows = executions.data ?? [];
  const logRow = rows.find((row) => row.id === logRowId) ?? null;
  const diagnosticsRow = rows.find((row) => row.id === diagnosticsRowId) ?? null;
  const isK8sApplication = isK8sApplicationJob(job);
  const showSyncing = executions.isFetching || syncingVisible;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (executions.isFetching) {
      window.setTimeout(() => {
        if (mountedRef.current) setSyncingVisible(true);
      }, 0);
      return;
    }
    if (!syncingVisible) return;
    const timer = window.setTimeout(() => setSyncingVisible(false), 650);
    return () => window.clearTimeout(timer);
  }, [executions.isFetching, syncingVisible]);

  return (
    <div className="rounded-xl border border-border-subtle bg-white p-5 shadow-card">
      <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-2">
        <div className="text-xs font-bold text-muted-foreground">执行记录</div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-7 px-2 text-xs"
          onClick={() => void executions.refetch()}
          disabled={!job?.id}
          aria-busy={showSyncing}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${showSyncing ? 'animate-spin [animation-duration:1.8s]' : ''}`} />
          {showSyncing ? '同步中' : '刷新'}
        </Button>
      </div>
      {!job?.id ? (
        <div className="mt-4 rounded-lg border border-dashed border-border bg-zinc-50 px-3 py-5 text-center text-xs font-semibold text-muted-foreground">
          请选择一个作业查看执行记录。
        </div>
      ) : executions.isLoading ? (
        <div className="mt-4 space-y-2">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="h-20 animate-pulse rounded-lg border border-border bg-slate-50" />
          ))}
        </div>
      ) : rows.length ? (
        <div className="mt-4 max-h-[calc(100vh-10rem)] space-y-3 overflow-y-auto pr-1">
          {rows.map((row) => {
            const statusMeta = getJobStatusMeta(row.status);
            const runtimeSummary = parseExecutionRuntimeSummary(row);
            const executorName = formatActorName(row.creatorName, row.createdBy);
            return (
              <div key={row.id ?? `${row.flinkJobId}-${row.startTime}`} className="overflow-hidden rounded-lg border border-border bg-white text-xs shadow-sm">
                <div className="flex w-full items-start justify-between gap-3 bg-slate-50/80 px-4 py-3 text-left">
                  <span className="min-w-0 space-y-1">
                    <span className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-800">执行 #{row.id ?? '-'}</span>
                      <Badge tone={statusTone(row.status)}>{statusMeta?.label || row.status || '未知'}</Badge>
                    </span>
                    <span className="block text-muted-foreground">开始于 {formatDateTime(row.startTime)} · 执行人：{executorName}</span>
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 border-t border-border/70 px-4 py-3 text-muted-foreground sm:grid-cols-2">
                  <div className="min-w-0 rounded-md bg-zinc-50 px-3 py-2 sm:col-span-2">
                    <div className="text-[10px] font-bold uppercase text-muted-foreground">Flink Job ID</div>
                    <Tooltip asChild content={row.flinkJobId || '-'}><div className="mt-1 break-all font-mono text-[11px] font-semibold leading-5 text-slate-700">
                      <FlinkJobIdLink jobId={job.id} flinkJobId={row.flinkJobId} status={row.status} />
                    </div></Tooltip>
                  </div>
                  {row.k8sDeploymentName ? (
                    <div className="min-w-0 rounded-md bg-zinc-50 px-3 py-2 sm:col-span-2">
                      <div className="text-[10px] font-bold uppercase text-muted-foreground">K8s Application</div>
                      <Tooltip asChild content={row.k8sDeploymentName}><div className="mt-1 break-all font-mono text-[11px] font-semibold leading-5 text-slate-700">
                        {row.k8sDeploymentName}
                      </div></Tooltip>
                    </div>
                  ) : null}
                  <div className="min-w-0 rounded-md bg-zinc-50 px-3 py-2">
                    <div className="text-[10px] font-bold uppercase text-muted-foreground">结束时间</div>
                    <div className="mt-1 whitespace-nowrap font-semibold text-slate-700">{formatDateTime(row.endTime)}</div>
                  </div>
                  <div className="min-w-0 rounded-md bg-zinc-50 px-3 py-2">
                    <div className="text-[10px] font-bold uppercase text-muted-foreground">耗时</div>
                    <div className="mt-1 font-semibold text-slate-700">{formatExecutionDuration(row.duration)}</div>
                  </div>
                  <div className="min-w-0 rounded-md bg-zinc-50 px-3 py-2">
                    <div className="text-[10px] font-bold uppercase text-muted-foreground">版本 / 并行度</div>
                    <div className="mt-1 truncate font-semibold text-slate-700">{runtimeSummary.versionName || row.versionName || '草稿'} / {runtimeSummary.parallelism ?? '-'}</div>
                  </div>
                  <div className="min-w-0 rounded-md bg-zinc-50 px-3 py-2">
                    <div className="text-[10px] font-bold uppercase text-muted-foreground">K8s 资源</div>
                    <div className="mt-1 truncate font-semibold text-slate-700">
                      JM {runtimeSummary.jobManagerMemory || '-'} / TM {runtimeSummary.taskManagerMemory || '-'} / Slots {runtimeSummary.taskSlots ?? '-'}
                    </div>
                  </div>
                  {runtimeSummary.applicationImage ? (
                    <div className="min-w-0 rounded-md bg-zinc-50 px-3 py-2 sm:col-span-2">
                      <div className="text-[10px] font-bold uppercase text-muted-foreground">镜像</div>
                      <Tooltip asChild content={runtimeSummary.applicationImage}><div className="mt-1 truncate font-mono text-[11px] font-semibold text-slate-700">
                        {runtimeSummary.applicationImage}
                      </div></Tooltip>
                    </div>
                  ) : null}
                </div>
                <div className="border-t border-border/70 px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-bold text-muted-foreground">执行日志</div>
                    <div className="flex items-center gap-2">
                      {isK8sApplication ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs"
                          onClick={() => setDiagnosticsRowId(row.id ?? null)}
                          disabled={!row.id}
                        >
                          <FileSearch className="h-3.5 w-3.5" />
                          诊断
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs"
                        onClick={() => setLogRowId(row.id ?? null)}
                        disabled={!row.id}
                      >
                        <Maximize2 className="h-3.5 w-3.5" />
                        查看日志
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="mt-4 rounded-lg border border-dashed border-border bg-zinc-50 px-3 py-5 text-center text-xs font-semibold text-muted-foreground">
          暂无执行记录。调试运行草稿或运行正式版本后会在这里记录每一次执行。
        </div>
      )}
      <ExecutionLogModal
        key={`log-${logRowId ?? 'closed'}`}
        job={job}
        onClose={() => setLogRowId(null)}
        open={Boolean(logRow)}
        row={logRow}
      />
      <K8sDiagnosticsModal
        key={`diagnostics-${diagnosticsRowId ?? 'closed'}`}
        job={job}
        onClose={() => setDiagnosticsRowId(null)}
        open={Boolean(diagnosticsRow)}
        row={diagnosticsRow}
      />
    </div>
  );
}
