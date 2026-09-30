import { Tooltip } from '@/components/ui';

export function SchedulerJobModeBadge({ mode }: { mode?: string }) {
  const label = mode === 'STREAMING' ? '流任务' : mode === 'BATCH' ? '批任务' : '模式未知';
  const color = mode === 'STREAMING' ? 'border-violet-100 bg-violet-50 text-violet-700'
    : mode === 'BATCH' ? 'border-cyan-100 bg-cyan-50 text-cyan-700' : 'border-slate-200 bg-slate-50 text-slate-500';
  return <Tooltip asChild content={mode === 'STREAMING' || mode === 'BATCH' ? `Flink 作业配置：${mode}` : '作业配置或历史快照未提供运行模式'}>
    <span className={`shrink-0 whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${color}`}>{label}</span>
  </Tooltip>;
}
