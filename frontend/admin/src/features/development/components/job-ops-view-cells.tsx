'use client';

import { Activity, Layers3 } from 'lucide-react';
import { type JobResponse } from '@/shared/api';
import { Badge, Tooltip } from '@/components/ui';
import { jobStatusLabel, jobStatusTone, runtimeModeLabel } from '@/shared/domain/job-labels';
import { isK8sApplicationJob, isK8sSessionJob } from '@/features/development/lib/execution-mode';
import { flinkJobAlertRuleCompactLabel, formatFlinkJobAlertRules } from '@/features/development/lib/job-alerts';

export function RuntimeModeIcon({ jobType, mode }: { jobType?: string; mode?: string }) {
  if (jobType !== 'SQL' && jobType !== 'JAR') {
    return null;
  }
  const isBatch = mode === 'BATCH';
  const Icon = isBatch ? Layers3 : Activity;
  return (
    <Tooltip content={runtimeModeLabel(mode)}>
      <span
        className={[
          'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border',
          isBatch
            ? 'border-amber-200 bg-amber-50 text-amber-700'
            : 'border-sky-200 bg-sky-50 text-sky-700',
        ].join(' ')}
        aria-label={runtimeModeLabel(mode)}
      >
        <Icon className="h-3.5 w-3.5" />
      </span>
    </Tooltip>
  );
}

function formatResourceValue(value?: number | string) {
  if (value === undefined || value === null || value === '') {
    return '-';
  }
  return String(value);
}

function formatCpu(value?: number) {
  if (value === undefined || value === null) {
    return '-';
  }
  return `${value}C`;
}

export function RuntimeResourceCell({ job }: { job: JobResponse }) {
  const parallelism = formatResourceValue(job.parallelism ?? 1);
  const jobManager = `${formatResourceValue(job.jobManagerMemory)} / ${formatCpu(job.jobManagerCpu)}`;
  const taskManager = `${formatResourceValue(job.taskManagerMemory)} / ${formatCpu(job.taskManagerCpu)} / Slots ${formatResourceValue(job.taskSlots)}`;

  return (
    <Tooltip
      content={(
        <div className="space-y-1 text-left">
          <div>并行度：{parallelism}</div>
          <div>JobManager：{jobManager}</div>
          <div>TaskManager：{taskManager}</div>
        </div>
      )}
      tooltipClassName="whitespace-normal"
    >
      <div className="min-w-[150px] space-y-1 text-xs font-semibold text-slate-500">
        <div className="flex items-center gap-1.5">
          <span className="w-7 shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-center text-[10px] font-bold text-slate-500">P</span>
          <span className="truncate text-slate-700">{parallelism}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-7 shrink-0 rounded bg-blue-50 px-1.5 py-0.5 text-center text-[10px] font-bold text-blue-600">JM</span>
          <span className="truncate">{jobManager}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-7 shrink-0 rounded bg-emerald-50 px-1.5 py-0.5 text-center text-[10px] font-bold text-emerald-600">TM</span>
          <span className="truncate">{taskManager}</span>
        </div>
      </div>
    </Tooltip>
  );
}

export function splitJobTags(tags?: string) {
  return (tags ?? '')
    .split(/[,\s，]+/)
    .map((tag) => tag.trim())
    .filter(Boolean);
}

export function JobTags({ tags, onSelect }: { tags?: string; onSelect: (tag: string) => void }) {
  const items = splitJobTags(tags);
  if (!items.length) {
    return null;
  }
  return (
    <Tooltip content={items.join(' / ')}>
      <div className="flex flex-wrap items-center gap-1.5">
        {items.map((tag) => {
          const isTest = tag.toLowerCase() === 'test';
          return (
            <button
              key={tag}
              type="button"
              onClick={() => onSelect(tag)}
              className={`inline-flex max-w-[120px] truncate rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition ${
                isTest
                  ? 'border-rose-200 bg-rose-50 text-rose-700 hover:border-rose-400 hover:bg-rose-100 hover:text-rose-800'
                  : 'border-slate-200 bg-white text-slate-500 hover:border-primary/30 hover:bg-primary/5 hover:text-primary'
              }`}
              aria-label={`按标签 ${tag} 筛选`}
            >
              {tag}
            </button>
          );
        })}
      </div>
    </Tooltip>
  );
}

export function actionButtonClass(enabled: boolean, tone: 'blue' | 'green' | 'red' | 'slate' | 'violet') {
  if (!enabled) {
    return 'h-7 w-7 border border-slate-200 bg-slate-50 p-0 text-slate-300';
  }
  const styles = {
    blue: 'border border-blue-200 bg-blue-50 text-blue-600 hover:bg-blue-100 hover:text-blue-700',
    green: 'border border-emerald-200 bg-emerald-50 text-emerald-600 hover:bg-emerald-100 hover:text-emerald-700',
    red: 'border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100 hover:text-rose-700',
    slate: 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900',
    violet: 'border border-violet-200 bg-violet-50 text-violet-600 hover:bg-violet-100 hover:text-violet-700',
  } as const;
  return `h-7 w-7 p-0 ${styles[tone]}`;
}

export function actionTooltip(base: string, enabled: boolean, reason: string) {
  return enabled ? base : `${base}不可用：${reason}`;
}

export function K8sOpsSummary({ job }: { job: JobResponse }) {
  if (isK8sSessionJob(job)) {
    const sessionStatus = (job.status || 'UNKNOWN').toUpperCase();
    const sessionStatusLabel: Record<string, string> = {
      RUNNING: '运行中',
      SUBMITTING: '提交中',
      FAILED: '异常',
      ERROR: '异常',
      FINISHED: '已完成',
      CANCELED: '已取消',
      CANCELLED: '已取消',
      SUSPENDED: '已暂停',
      UNKNOWN: '状态未知',
    };
    const label = sessionStatusLabel[sessionStatus] ?? jobStatusLabel(job.status);
    const tone = ['FAILED', 'ERROR'].includes(sessionStatus) ? 'danger'
      : ['SUBMITTING'].includes(sessionStatus) ? 'warning'
        : jobStatusTone(job.status);
    return (
      <Tooltip
        side="top"
        tooltipClassName="w-72 whitespace-pre-line text-left leading-5"
        content={[
          `K8s Session 作业状态: ${label}`,
          `Flink Job ID: ${job.flinkJobId || '等待回写'}`,
          '状态来自当前 Flink 作业运行状态；Session 集群本身由同一运行时中的作业共享。',
        ].join('\n')}
      >
        <Badge tone={tone} className="cursor-help select-none gap-1.5 px-2 py-1 text-[10px]">
          <span className={['h-1.5 w-1.5 shrink-0 rounded-full', sessionStatus === 'RUNNING' ? 'bg-emerald-500' : ['FAILED', 'ERROR'].includes(sessionStatus) ? 'bg-rose-500' : ['SUBMITTING'].includes(sessionStatus) ? 'bg-amber-500' : 'bg-slate-400'].join(' ')} />
          K8s {label}
        </Badge>
      </Tooltip>
    );
  }
  if (!isK8sApplicationJob(job)) {
    return <span className="text-xs font-semibold text-slate-300 select-none">-</span>;
  }
  const k8sStatus = job.k8sRuntimeStatus ?? (job.k8sDeploymentName ? 'UNKNOWN' : 'NOT_RUNNING');
  if (k8sStatus === 'NOT_RUNNING') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-bold text-slate-400 shadow-sm select-none">
        <span className="h-1.5 w-1.5 rounded-full bg-slate-300" />
        K8s 未运行
      </span>
    );
  }
  const k8sStatusLabel = ({
    ABNORMAL: '异常',
    CANCELED: '已取消',
    CANCELLED: '已取消',
    DEPLOYING: '部署中',
    FINISHED: '已完成',
    NOT_RUNNING: '未运行',
    RUNNING: '运行中',
    SUBMITTING: '提交中',
    SUSPENDED: '已暂停',
    UNKNOWN: '状态未知',
  } as Record<string, string>)[k8sStatus] ?? '状态未知';
  const tone = k8sStatus === 'RUNNING' ? 'success'
    : k8sStatus === 'ABNORMAL' ? 'danger'
      : ['DEPLOYING', 'SUBMITTING', 'SUSPENDED'].includes(k8sStatus) ? 'warning'
        : jobStatusTone(job.status);
  const dotClass = k8sStatus === 'RUNNING' ? 'bg-emerald-500'
    : ['DEPLOYING', 'SUBMITTING'].includes(k8sStatus) ? 'bg-amber-500' : 'bg-slate-400';
  return (
    <Tooltip
      side="top"
      tooltipClassName="w-72 whitespace-pre-line text-left leading-5"
      content={[
        `K8s 状态: ${k8sStatusLabel}`,
        `作业状态: ${jobStatusLabel(job.status)}`,
        `FlinkDeployment: ${job.k8sDeploymentName}`,
        `Flink Job ID: ${job.flinkJobId || '等待回写'}`,
        '来源: 后端 watcher 定时同步数据库；诊断详情请点操作列的“诊断”。',
      ].join('\n')}
    >
      <Badge tone={tone} className="cursor-help select-none gap-1.5 px-2 py-1 text-[10px]">
        <span className={['h-1.5 w-1.5 rounded-full shrink-0', dotClass].join(' ')} />
        K8s {k8sStatusLabel}
      </Badge>
    </Tooltip>
  );
}

const ALERT_RULE_TONES: Record<string, string> = {
  FAILED: 'border-rose-200 bg-rose-50 text-rose-600',
  CANCELED: 'border-slate-200 bg-slate-50 text-slate-600',
  FINISHED: 'border-emerald-200 bg-emerald-50 text-emerald-600',
};

export function isLatestK8sImageBuilding(job: JobResponse) {
  return isK8sApplicationJob(job) && job.latestVersionImagePublishStatus === 'BUILDING';
}

export function AlertCell({ channelName, job }: { channelName?: string; job: JobResponse }) {
  if (!job.alertChannelId) {
    return <span className="text-xs font-semibold text-slate-300">未配置</span>;
  }
  const rules = (job.alertRule || 'FAILED')
    .split(',')
    .map((rule) => rule.trim())
    .filter(Boolean);
  const displayName = channelName || '已启用';
  return (
    <Tooltip
      tooltipClassName="max-w-xs whitespace-normal text-left"
      content={(
        <div className="space-y-1">
          <div>通知渠道：{displayName}</div>
          <div>触发策略：{formatFlinkJobAlertRules(rules)}</div>
          {job.alertRecipients ? <div>@ 谁：{job.alertRecipients}</div> : null}
        </div>
      )}
    >
      <div className="min-w-0 max-w-full space-y-1">
        <div className="truncate text-xs font-bold text-slate-700">{displayName}</div>
        <div className="flex flex-wrap gap-1">
          {rules.length ? rules.map((rule) => (
            <span
              key={rule}
              className={[
                'inline-flex h-5 items-center rounded-full border px-1.5 text-[10px] font-bold leading-none',
                ALERT_RULE_TONES[rule] || 'border-slate-200 bg-white text-slate-500',
              ].join(' ')}
            >
              {flinkJobAlertRuleCompactLabel(rule)}
            </span>
          )) : (
            <span className="inline-flex h-5 items-center rounded-full border border-amber-200 bg-amber-50 px-1.5 text-[10px] font-bold text-amber-600">未选择</span>
          )}
        </div>
      </div>
    </Tooltip>
  );
}
