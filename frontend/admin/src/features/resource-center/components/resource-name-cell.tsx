import type { ReactNode } from 'react';

export function ResourceNameCell({ name, description, badge }: {
  name?: string;
  description?: string;
  badge?: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <div className="flex min-w-0 items-center gap-2">
        <span className="min-w-0 break-words font-bold text-slate-900">{name || '-'}</span>
        {badge}
      </div>
      {description?.trim() ? (
        <div className="mt-1 whitespace-pre-wrap break-words text-xs font-medium text-slate-500">{description}</div>
      ) : null}
    </div>
  );
}
