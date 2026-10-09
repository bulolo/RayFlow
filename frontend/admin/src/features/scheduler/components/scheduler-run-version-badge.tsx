'use client';

import { Tooltip } from '@/components/ui';
import { flinkJobSchedulePublishBadge } from '@/features/scheduler/utils';
import { cn } from '@/lib/utils';

const statusDotClasses: Record<ReturnType<typeof flinkJobSchedulePublishBadge>['tone'], string> = {
  neutral: 'bg-slate-400',
  success: 'bg-emerald-500',
  warning: 'bg-amber-500',
  danger: 'bg-rose-500',
  info: 'bg-blue-500 animate-pulse',
};

export function SchedulerRunVersionBadge({
  className = '',
  latestVersion,
  latestVersionImagePublishStatus,
  publishStatus,
}: {
  className?: string;
  latestVersion?: string;
  latestVersionImagePublishStatus?: string;
  publishStatus?: string;
}) {
  const badge = flinkJobSchedulePublishBadge(publishStatus, latestVersion, latestVersionImagePublishStatus);

  return (
    <Tooltip asChild content={`${badge.statusLabel}：${badge.title}`}>
      <span
        aria-label={latestVersion?.trim() ? `运行版本 ${latestVersion.trim()}` : badge.label}
        className={cn(
          'relative inline-flex shrink-0 items-center whitespace-nowrap rounded-md bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-400 ring-1 ring-slate-200',
          className,
        )}
      >
        {latestVersion?.trim() ? (
          <span className="font-bold text-slate-700">{latestVersion.trim()}</span>
        ) : (
          <span className="font-bold text-slate-500">{badge.label}</span>
        )}
        <span
          aria-label={badge.statusLabel}
          className={`absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full ring-1 ring-white ${statusDotClasses[badge.tone]}`}
        />
      </span>
    </Tooltip>
  );
}
