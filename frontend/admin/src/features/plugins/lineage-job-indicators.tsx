'use client';

import { Tooltip } from '@/components/ui';
import { Activity, CircleHelp, Layers3, Radio } from 'lucide-react';

export function LineageModeIcon({ mode, className = 'h-3.5 w-3.5', focusable = false }: { mode?: string; className?: string; focusable?: boolean }) {
  const Icon = mode === 'STREAMING' ? Activity : mode === 'BATCH' ? Layers3 : CircleHelp;
  const label = mode === 'STREAMING' ? '流处理' : mode === 'BATCH' ? '批处理' : '模式未知';
  return <Tooltip asChild content={label}>
    <span role="img" aria-label={label} tabIndex={focusable ? 0 : undefined} className="inline-flex shrink-0 cursor-help items-center text-indigo-700">
      <Icon className={className} aria-hidden="true" />
    </span>
  </Tooltip>;
}

export function LineageRealtimeIndicator({ refreshSeconds, focusable = false }: { refreshSeconds: number; focusable?: boolean }) {
  return <Tooltip asChild content={`作业状态实时读取，每 ${refreshSeconds} 秒刷新`}>
    <span role="img" aria-label={`作业状态实时读取，每 ${refreshSeconds} 秒刷新`} tabIndex={focusable ? 0 : undefined} className="inline-flex shrink-0 cursor-help items-center text-emerald-600">
      <Radio className="h-3.5 w-3.5" aria-hidden="true" />
    </span>
  </Tooltip>;
}
