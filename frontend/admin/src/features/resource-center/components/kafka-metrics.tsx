'use client';

import { Tooltip } from '@/components/ui';
import { cn } from '@/lib/utils';
import { type ReactNode } from 'react';

export function MetricGroup({ children, title }: { children: ReactNode; title: string }) {
  return (
    <section className="min-w-0">
      <h5 className="mb-2 px-1 text-sm font-semibold text-slate-500">{title}</h5>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-0.5 overflow-hidden border border-border-subtle bg-slate-200/70">
        {children}
      </div>
    </section>
  );
}

export function MetricBlock({
  alert,
  alertTone = 'danger',
  label,
  title,
  value,
  valueTone = 'normal',
}: {
  alert?: boolean;
  alertTone?: 'success' | 'danger';
  label: string;
  title?: string;
  value: string;
  valueTone?: 'normal' | 'muted' | 'danger';
}) {
  return (
    <div className="flex h-[68px] min-w-[9rem] flex-col justify-center bg-white px-4 py-3 text-slate-800">
      <Tooltip asChild content={title}>
        <div className="flex items-center gap-2 text-xs font-medium text-slate-400">
          <span>{label}</span>
          {alert ? (
            <span
              className={cn(
                'h-1.5 w-1.5 rounded-full',
                alertTone === 'success' ? 'bg-emerald-500' : 'bg-red-500',
              )}
            />
          ) : null}
        </div>
      </Tooltip>
      <Tooltip asChild content={value}>
        <div
          className={cn(
            'mt-1 truncate text-sm font-semibold',
            valueTone === 'danger'
              ? 'text-red-600'
              : valueTone === 'muted'
                ? 'text-slate-400'
                : 'text-slate-800',
          )}
        >
          {value}
        </div>
      </Tooltip>
    </div>
  );
}

export function InfoBlock({ label, value }: { label: string; value?: string }) {
  return (
    <span className="inline-flex h-6 max-w-[12rem] items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2 text-xs font-bold text-slate-600">
      <span className="shrink-0 text-slate-400">{label}</span>
      <Tooltip asChild content={value}>
        <span className="min-w-0 truncate text-slate-700">{value || '-'}</span>
      </Tooltip>
    </span>
  );
}
