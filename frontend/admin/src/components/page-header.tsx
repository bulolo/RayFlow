import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface PageHeaderProps {
  title: string;
  description?: string;
  eyebrow?: string;
  actions?: ReactNode;
  className?: string;
}

export function PageHeader({
  title,
  description,
  eyebrow,
  actions,
  className,
}: PageHeaderProps) {
  return (
    <div
      className={cn(
        'flex flex-col gap-4 border-b border-border-subtle pb-6 sm:flex-row sm:items-start sm:justify-between',
        className,
      )}
    >
      <div className="min-w-0">
        {eyebrow ? <div className="label-xs">{eyebrow}</div> : null}
        <h1 className={cn('text-3xl font-bold text-slate-900', eyebrow ? 'mt-2' : undefined)}>{title}</h1>
        {description ? <p className="mt-2 text-sm font-medium text-slate-500/90">{description}</p> : null}
      </div>
      {actions ? <div className="shrink-0 self-start sm:self-center">{actions}</div> : null}
    </div>
  );
}
