'use client';

import { Activity, Layers3 } from 'lucide-react';
import { type FlinkJobResponse } from '@/shared/api';
import { Badge, Tooltip } from '@/components/ui';
import { isActiveJobStatus, jobStatusLabel, jobStatusTone, runtimeModeLabel } from '@/shared/domain/job-labels';
import { isK8sApplicationJob } from '@/features/development/lib/execution-mode';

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

export function RuntimeResourceCell({ job }: { job: FlinkJobResponse }) {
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

export function K8sOpsSummary({ job }: { job: FlinkJobResponse }) {
  if (!isK8sApplicationJob(job)) {
    return <span className="text-xs font-semibold text-slate-300 select-none">-</span>;
  }
  if (!job.k8sDeploymentName) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-bold text-slate-400 shadow-sm select-none">
        <span className="h-1.5 w-1.5 rounded-full bg-slate-300" />
        K8s 未运行
      </span>
    );
  }
  const tone = jobStatusTone(job.status);
  const dotClass = isActiveJobStatus(job.status) ? 'bg-emerald-500' : 'bg-slate-400';
  return (
    <Tooltip
      side="top"
      tooltipClassName="w-72 whitespace-pre-line text-left leading-5"
      content={[
        `状态: ${jobStatusLabel(job.status)}`,
        `FlinkDeployment: ${job.k8sDeploymentName}`,
        `Flink Job ID: ${job.flinkJobId || '等待回写'}`,
        '来源: 后端 watcher 定时同步数据库；诊断详情请点操作列的“诊断”。',
      ].join('\n')}
    >
      <Badge tone={tone} className="cursor-help select-none gap-1.5 px-2 py-1 text-[10px]">
        <span className={['h-1.5 w-1.5 rounded-full shrink-0', dotClass].join(' ')} />
        K8s {jobStatusLabel(job.status)}
      </Badge>
    </Tooltip>
  );
}

const ALERT_RULE_LABELS: Record<string, string> = {
  FAILED: '失败',
  CANCELED: '取消',
  FINISHED: '完成',
};

const ALERT_RULE_TONES: Record<string, string> = {
  FAILED: 'border-rose-200 bg-rose-50 text-rose-600',
  CANCELED: 'border-slate-200 bg-slate-50 text-slate-600',
  FINISHED: 'border-emerald-200 bg-emerald-50 text-emerald-600',
};

export function isLatestK8sImageBuilding(job: FlinkJobResponse) {
  return isK8sApplicationJob(job) && job.latestVersionImagePublishStatus === 'BUILDING';
}

export function AlertCell({ channelName, job }: { channelName?: string; job: FlinkJobResponse }) {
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
          <div>触发策略：{rules.map((rule) => ALERT_RULE_LABELS[rule] || rule).join('、') || '未选择'}</div>
        </div>
      )}
    >
      <div className="min-w-[190px] max-w-[230px] space-y-1">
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
              {ALERT_RULE_LABELS[rule] || rule}
            </span>
          )) : (
            <span className="inline-flex h-5 items-center rounded-full border border-amber-200 bg-amber-50 px-1.5 text-[10px] font-bold text-amber-600">未选择</span>
          )}
        </div>
      </div>
    </Tooltip>
  );
}

export function publishActionTooltip(
  job: FlinkJobResponse,
  enabled: boolean,
  reason: string,
  options: { hasUnsavedChanges?: boolean } = {},
) {
  const action = options.hasUnsavedChanges
    ? isK8sApplicationJob(job) ? '保存当前草稿，发布新版本并构建镜像' : '保存当前草稿并发布新版本'
    : isK8sApplicationJob(job) ? '发布当前保存定义并构建镜像' : '发布当前保存定义';
  if (!enabled) return `发布不可用\n原因：${reason}`;
  const active = isActiveJobStatus(job.status);
  const runningVersion = active ? job.currentRunningVersionName || '草稿' : null;
  const latestVersion = job.latestVersionName;
  const lines = [`操作：${action}`];
  if (runningVersion) {
    lines.push(`当前运行：${runningVersion}`);
  }
  if (latestVersion) {
    const versionNote = runningVersion
      ? runningVersion === latestVersion ? '（与运行版本一致）' : '（重新运行后生效）'
      : '';
    lines.push(`最新发布：${latestVersion}${versionNote}`);
  }
  if (options.hasUnsavedChanges) {
    return [...lines, '草稿状态：有未保存修改（发布时会先保存）'].join('\n');
  }
  if (job.publishStatus === 'OUTDATED') {
    return [...lines, '草稿状态：已修改，尚未发布'].join('\n');
  }
  if (job.publishStatus === 'UNPUBLISHED') {
    return [...lines, '发布状态：尚无发布版本'].join('\n');
  }
  return [...lines, '本次发布：将创建新版本'].join('\n');
}
