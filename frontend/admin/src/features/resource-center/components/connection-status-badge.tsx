import { cn } from '@/lib/utils';

export function ConnectionStatusBadge({ status }: { status: string }) {
  const active = status === '健康';
  const inactive = status === '停用';
  const unreachable = status === '不可用' || status === 'UNREACHABLE';
  return (
    <span
      className={cn(
        'rounded-full px-2 py-0.5 text-[11px] font-bold ring-1',
        active
          ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
          : inactive
            ? 'bg-slate-100 text-slate-600 ring-slate-200'
            : unreachable
              ? 'bg-rose-50 text-rose-700 ring-rose-200'
              : 'bg-amber-50 text-amber-700 ring-amber-200',
      )}
    >
      {status}
    </span>
  );
}
