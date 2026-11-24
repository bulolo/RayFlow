'use client';

import type { ReactNode } from 'react';
import { Gauge } from 'lucide-react';
import { Badge, Button, Tooltip } from '@/components/ui';
import type { PublishAttentionTone } from '@/features/development/lib/publish-status';

interface EditorToolButtonProps {
  children: ReactNode;
  className: string;
  disabled?: boolean;
  onClick: () => void;
  statusDot?: PublishAttentionTone;
  tooltip: string;
  tooltipClassName?: string;
}

export function EditorToolButton({
  children,
  className,
  disabled = false,
  onClick,
  statusDot,
  tooltip,
  tooltipClassName,
}: EditorToolButtonProps) {
  return (
    <Tooltip content={tooltip} tooltipClassName={tooltipClassName}>
      <Button
        onClick={() => onClick()}
        disabled={disabled}
        variant="ghost"
        size="sm"
        className={`${className}${statusDot ? ' relative' : ''}`}
        aria-label={tooltip}
      >
        <ActionStatusDot tone={statusDot} />
        {children}
      </Button>
    </Tooltip>
  );
}

export function EditorMonitoringToolButton({ disabled, onClick, tooltip }: { disabled: boolean; onClick: () => void; tooltip: string }) {
  return <span title={tooltip} className="inline-flex"><EditorToolButton
    onClick={onClick}
    disabled={disabled}
    className="flex h-7 w-7 items-center justify-center p-0 text-cyan-700 transition-all hover:bg-cyan-50 hover:text-cyan-800 disabled:opacity-30"
    tooltip={tooltip}
  ><Gauge className="h-4 w-4" /></EditorToolButton></span>;
}

export function ActionStatusDot({ tone }: { tone?: PublishAttentionTone }) {
  if (!tone) return null;
  return (
    <span
      aria-hidden="true"
      className={`absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full ring-2 ring-white ${tone === 'amber' ? 'bg-amber-500' : 'bg-blue-500'}`}
    />
  );
}

export function getJobStatusMeta(status?: string) {
  if (!status) return null;

  if (status === 'CREATED') {
    return {
      label: '未启动',
      dotClass: 'bg-zinc-400',
      badgeClass: 'border-zinc-200 bg-zinc-50 text-muted-foreground',
    };
  }

  if (status === 'SUBMITTING') {
    return {
      label: '提交中',
      dotClass: 'bg-amber-500',
      badgeClass: 'border-amber-200/60 bg-amber-50 text-amber-700',
    };
  }

  if (status === 'RUNNING') {
    return {
      label: '运行中',
      dotClass: 'bg-emerald-500',
      badgeClass: 'border-emerald-200/60 bg-emerald-50 text-emerald-700',
    };
  }

  if (status === 'FINISHED') {
    return {
      label: '已完成',
      dotClass: 'bg-sky-500',
      badgeClass: 'border-sky-200/60 bg-sky-50 text-sky-700',
    };
  }

  if (status === 'FAILED' || status === 'ERROR') {
    return {
      label: '失败',
      dotClass: 'bg-rose-500',
      badgeClass: 'border-rose-200/60 bg-rose-50 text-rose-700',
    };
  }

  if (status === 'CANCELED' || status === 'STOPPED') {
    return {
      label: '已停止',
      dotClass: 'bg-zinc-400',
      badgeClass: 'border-zinc-200 bg-zinc-50 text-muted-foreground',
    };
  }

  if (status === 'PENDING') {
    return {
      label: '等待中',
      dotClass: 'bg-amber-500',
      badgeClass: 'border-amber-200/60 bg-amber-50 text-amber-700',
    };
  }

  return {
    label: status,
    dotClass: 'bg-zinc-300',
    badgeClass: 'border-zinc-200 bg-zinc-50 text-muted-foreground',
  };
}

export function InfoRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="last:border-0 flex items-center justify-between gap-4 border-b border-border/80 py-2">
      <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{label}</span>
      <span className="select-all break-all text-right text-xs font-semibold text-foreground">{value}</span>
    </div>
  );
}

export { Badge };
