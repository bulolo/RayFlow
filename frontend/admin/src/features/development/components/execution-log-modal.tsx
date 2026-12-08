'use client';

import { Tooltip } from '@/components/ui';
import { CheckCircle2, CircleAlert, Loader2, Terminal, XCircle } from 'lucide-react';
import { useState } from 'react';
import type { JobExecutionResponse, JobResponse } from '@/shared/api';
import { Modal } from '@/components/ui';
import { Badge, getJobStatusMeta } from '@/features/development/components/job-editor-shared';
import {
  buildRayFlowExecutionInfo,
  executionLogLabel,
  executionStageLabel,
  formatExecutionDuration,
  formatExecutionTime,
  isActiveExecutionStatus,
  parseExecutionRuntimeSummary,
} from '@/features/development/lib/job-executions';
import { statusTone } from '@/shared/ui/status-tone';
import { FlinkJobIdLink } from '@/components/data-display/flink-job-id-link';

type ExecutionLogTab = 'overview' | 'flink' | 'rayflow';

function executionOverviewMeta(row: JobExecutionResponse | null, isNonFlinkJob: boolean, isStarRocksSql = false) {
  if (row?.status === 'FINISHED') {
    return {
      icon: CheckCircle2,
      title: '执行成功',
      description: '作业已正常结束。',
      className: 'border-emerald-200 bg-emerald-50 text-emerald-700',
      iconClassName: 'text-emerald-600',
    };
  }
  if (row?.status === 'FAILED' || row?.status === 'ERROR') {
    if (isNonFlinkJob) {
      return {
        icon: XCircle,
        title: isStarRocksSql ? '数据库 SQL 执行失败' : 'Shell 执行失败',
        description: isStarRocksSql ? 'StarRocks 查询、写入或结果断言失败，请查看执行输出。' : '远程 Shell 命令执行失败，请查看终端输出和 RayFlow 信息。',
        className: 'border-rose-200 bg-rose-50 text-rose-700',
        iconClassName: 'text-rose-600',
      };
    }
    return {
      icon: XCircle,
      title: row.flinkJobId ? 'Flink 运行失败' : '提交失败',
      description: row.flinkJobId ? '作业已提交到 Flink，但运行过程中失败。' : '作业未成功提交到 Flink，因此没有 Flink Job ID。',
      className: 'border-rose-200 bg-rose-50 text-rose-700',
      iconClassName: 'text-rose-600',
    };
  }
  if (isActiveExecutionStatus(row?.status)) {
    return {
      icon: Loader2,
      title: '执行中',
      description: '作业仍在运行或等待提交，执行记录会继续刷新。',
      className: 'border-amber-200 bg-amber-50 text-amber-700',
      iconClassName: 'animate-spin text-amber-600',
    };
  }
  return {
    icon: Terminal,
    title: executionStageLabel(row, isStarRocksSql ? 'STARROCKS_SQL' : isNonFlinkJob ? 'SHELL' : undefined),
    description: '当前执行状态可在 RayFlow 信息中查看。',
    className: 'border-slate-200 bg-slate-50 text-slate-700',
    iconClassName: 'text-slate-500',
  };
}

function runtimeResourceText(runtimeSummary: ReturnType<typeof parseExecutionRuntimeSummary>) {
  return `JM ${runtimeSummary.jobManagerMemory || '-'} / ${runtimeSummary.jobManagerCpu ?? '-'} CPU · TM ${runtimeSummary.taskManagerMemory || '-'} / ${runtimeSummary.taskManagerCpu ?? '-'} CPU · Slots ${runtimeSummary.taskSlots ?? '-'}`;
}

export function ExecutionLogModal({
  job,
  onClose,
  open,
  row,
}: {
  job: JobResponse | null;
  onClose: () => void;
  open: boolean;
  row: JobExecutionResponse | null;
}) {
  const statusMeta = getJobStatusMeta(row?.status);
  const [activeTab, setActiveTab] = useState<ExecutionLogTab>('flink');
  const flinkLog = row?.errorLog?.trim() || '';
  const rayFlowInfo = buildRayFlowExecutionInfo(row, job);
  const runtimeSummary = parseExecutionRuntimeSummary(row);
  const isShell = job?.jobType === 'SHELL';
  const isStarRocksSql = job?.jobType === 'STARROCKS_SQL';
  const isNonFlinkJob = isShell || isStarRocksSql;
  const overviewMeta = executionOverviewMeta(row, isNonFlinkJob, isStarRocksSql);
  const OverviewIcon = overviewMeta.icon;
  const logLabel = isStarRocksSql ? (row?.status === 'FAILED' || row?.status === 'ERROR' ? '数据库 SQL 错误' : '数据库 SQL 输出') : executionLogLabel(row, isShell ? 'SHELL' : undefined);

  const tabs: Array<{ key: ExecutionLogTab; label: string }> = [
    { key: 'overview', label: '概览' },
    { key: 'flink', label: logLabel },
    { key: 'rayflow', label: 'RayFlow 信息' },
  ];

  return (
    <Modal
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
      title={row?.id ? `执行日志 #${row.id}` : '执行日志'}
      titleExtra={<Badge tone={statusTone(row?.status)}>{statusMeta?.label || row?.status || '未知'}</Badge>}
      showSubmit={false}
      cancelLabel="关闭"
      size="wide"
      className="h-[86vh]"
      bodyClassName="overflow-hidden p-0"
    >
      <div className="flex h-full min-h-0 flex-col">
        <div className="grid shrink-0 grid-cols-1 gap-2 border-b border-border-subtle bg-slate-50/80 p-4 text-xs sm:grid-cols-4">
          <div className="rounded-md bg-white px-3 py-2">
            <div className="text-[10px] font-bold uppercase text-muted-foreground">开始时间</div>
            <div className="mt-1 font-semibold text-slate-700">{formatExecutionTime(row?.startTime)}</div>
          </div>
          <div className="rounded-md bg-white px-3 py-2">
            <div className="text-[10px] font-bold uppercase text-muted-foreground">结束时间</div>
            <div className="mt-1 font-semibold text-slate-700">{formatExecutionTime(row?.endTime)}</div>
          </div>
          <div className="rounded-md bg-white px-3 py-2">
            <div className="text-[10px] font-bold uppercase text-muted-foreground">耗时</div>
            <div className="mt-1 font-semibold text-slate-700">{formatExecutionDuration(row?.duration)}</div>
          </div>
          <div className="min-w-0 rounded-md bg-white px-3 py-2">
          <div className="text-[10px] font-bold uppercase text-muted-foreground">{isShell ? '目标服务器' : isStarRocksSql ? '数据库连接' : 'Flink Job ID'}</div>
            {isNonFlinkJob ? (
              <div className="mt-1 truncate font-mono text-[11px] font-semibold text-slate-700">
                {isShell ? (runtimeSummary.serverConnectionId ? `服务器连接 #${runtimeSummary.serverConnectionId}` : '-') : (runtimeSummary.dataSourceConnectionId ? `数据源 #${runtimeSummary.dataSourceConnectionId}` : runtimeSummary.starrocksConnectionId ? `StarRocks 连接 #${runtimeSummary.starrocksConnectionId}` : '-')}
              </div>
            ) : (
              <Tooltip asChild content={row?.flinkJobId || '-'}><div className="mt-1 truncate font-mono text-[11px] font-semibold text-slate-700">
                <FlinkJobIdLink jobId={job?.id} flinkJobId={row?.flinkJobId} status={row?.status} />
              </div></Tooltip>
            )}
          </div>
          {row?.k8sDeploymentName ? (
            <div className="min-w-0 rounded-md bg-white px-3 py-2">
              <div className="text-[10px] font-bold uppercase text-muted-foreground">K8s Application</div>
              <Tooltip asChild content={row.k8sDeploymentName}><div className="mt-1 truncate font-mono text-[11px] font-semibold text-slate-700">
                {row.k8sDeploymentName}
              </div></Tooltip>
            </div>
          ) : null}
          {isNonFlinkJob ? (
            <div className="min-w-0 rounded-md bg-white px-3 py-2 sm:col-span-4">
              <div className="text-[10px] font-bold uppercase text-muted-foreground">运行版本</div>
              <div className="mt-1 truncate text-[11px] font-semibold text-slate-700">
                {runtimeSummary.versionName || row?.versionName || '草稿'} · {isShell ? 'SSH 远程执行' : 'JDBC 执行'}
              </div>
            </div>
          ) : (
            <>
              <div className="min-w-0 rounded-md bg-white px-3 py-2 sm:col-span-2">
                <div className="text-[10px] font-bold uppercase text-muted-foreground">运行配置</div>
                <Tooltip asChild content={runtimeResourceText(runtimeSummary)}><div className="mt-1 truncate text-[11px] font-semibold text-slate-700">
                  {runtimeSummary.versionName || row?.versionName || '草稿'} · 并行度 {runtimeSummary.parallelism ?? '-'} · {runtimeResourceText(runtimeSummary)}
                </div></Tooltip>
              </div>
              <div className="min-w-0 rounded-md bg-white px-3 py-2 sm:col-span-2">
                <div className="text-[10px] font-bold uppercase text-muted-foreground">镜像</div>
                <Tooltip asChild content={runtimeSummary.applicationImage || '-'}><div className="mt-1 truncate font-mono text-[11px] font-semibold text-slate-700">
                  {runtimeSummary.applicationImage || '-'}
                </div></Tooltip>
              </div>
            </>
          )}
        </div>
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-border-subtle bg-white px-4">
          <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1">
            {tabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                className={`h-7 rounded px-3 text-xs font-bold transition-colors ${activeTab === tab.key ? 'bg-white text-slate-900 shadow-sm' : 'text-muted-foreground hover:text-slate-900'}`}
                onClick={() => setActiveTab(tab.key)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
        {activeTab === 'overview' ? (
          <div className="min-h-0 flex-1 overflow-auto bg-white p-5">
            <div className={`mb-4 flex items-start gap-3 rounded-lg border p-4 ${overviewMeta.className}`}>
              <OverviewIcon className={`mt-0.5 h-6 w-6 shrink-0 ${overviewMeta.iconClassName}`} />
              <div className="min-w-0">
                <div className="text-base font-bold">{overviewMeta.title}</div>
                <div className="mt-1 text-sm font-medium leading-6 opacity-80">{overviewMeta.description}</div>
              </div>
            </div>
            <div className="grid gap-3 text-sm md:grid-cols-2">
              <div className="rounded-lg border border-border bg-slate-50 p-4">
                <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
                  <OverviewIcon className={`h-4 w-4 ${overviewMeta.iconClassName}`} />
                  执行阶段
                </div>
                <div className="mt-2 text-base font-bold text-slate-900">{executionStageLabel(row, isStarRocksSql ? 'STARROCKS_SQL' : isShell ? 'SHELL' : undefined)}</div>
                <div className="mt-2 text-sm font-medium leading-6 text-muted-foreground">
                  {isShell ? '当前 Shell 作业的执行生命周期阶段。' : isStarRocksSql ? '当前 数据库 SQL 作业的执行生命周期阶段。' : '当前执行的生命周期阶段，用来区分提交失败、Flink 运行失败、成功完成和执行中。'}
                </div>
              </div>
              <div className="rounded-lg border border-border bg-slate-50 p-4">
                <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
                  {flinkLog ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <CircleAlert className="h-4 w-4 text-amber-600" />}
                  日志可用性
                </div>
                <div className="mt-2 text-base font-bold text-slate-900">{flinkLog ? `已采集${logLabel}` : `暂无${logLabel}`}</div>
                <div className="mt-2 text-sm font-medium leading-6 text-muted-foreground">
                  {flinkLog ? `可在「${logLabel}」tab 查看完整日志。` : '当前执行没有可用日志。'}
                </div>
              </div>
            </div>
          </div>
        ) : activeTab === 'flink' ? (
          <div className="flex min-h-0 flex-1 flex-col bg-slate-950">
            <div className="flex h-10 shrink-0 items-center gap-2 border-b border-slate-800 px-4 text-xs font-bold text-zinc-400">
              <Terminal className="h-3.5 w-3.5 text-amber-500" />
              {logLabel}
            </div>
            <pre className="min-h-0 flex-1 overflow-auto p-5 font-mono text-[12px] leading-5 text-slate-100">
              {flinkLog || `暂无${logLabel}。`}
            </pre>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col bg-slate-950">
            <div className="flex h-10 shrink-0 items-center gap-2 border-b border-slate-800 px-4 text-xs font-bold text-zinc-400">
              <Terminal className="h-3.5 w-3.5 text-amber-500" />
              RayFlow 执行信息
            </div>
            <pre className="min-h-0 flex-1 overflow-auto p-5 font-mono text-[12px] leading-5 text-slate-100">
              {rayFlowInfo}
            </pre>
          </div>
        )}
      </div>
    </Modal>
  );
}
