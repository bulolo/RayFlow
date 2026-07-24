import { Tooltip } from '@/components/ui';
import { cn } from '@/lib/utils';

export function ResourceDefinitionCard({ className, label, value }: { className?: string; label: string; value: string }) {
  return (
    <div className={cn('min-w-0 rounded-lg border border-border-subtle bg-slate-50 px-3 py-2.5', className)}>
      <div className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{label}</div>
      <Tooltip asChild content={value}><div className="mt-1 truncate text-xs font-bold text-slate-800">{value}</div></Tooltip>
    </div>
  );
}
