import { Tooltip } from '@/components/ui';
import { Activity, CircleHelp, Layers3 } from 'lucide-react';

export function SchedulerJobModeBadge({ mode }: { mode?: string }) {
  const isStreaming = mode === 'STREAMING';
  const isBatch = mode === 'BATCH';
  const label = isStreaming ? '流任务' : isBatch ? '批任务' : '模式未知';
  const Icon = isStreaming ? Activity : isBatch ? Layers3 : CircleHelp;
  const color = isStreaming
    ? 'border-sky-200 bg-sky-50 text-sky-700'
    : isBatch
      ? 'border-amber-200 bg-amber-50 text-amber-700'
      : 'border-slate-200 bg-slate-50 text-slate-500';
  const description = isStreaming || isBatch
    ? `Flink 作业运行模式：${label}`
    : '作业配置或历史快照未提供运行模式';

  return (
    <Tooltip asChild content={description}>
      <span
        aria-label={label}
        className={`inline-flex h-5 shrink-0 items-center justify-center gap-0.5 rounded-md border px-1 text-[10px] font-bold leading-none ${color}`}
      >
        <Icon className="h-3 w-3" />
        {isStreaming ? '流' : isBatch ? '批' : '?'}
      </span>
    </Tooltip>
  );
}
