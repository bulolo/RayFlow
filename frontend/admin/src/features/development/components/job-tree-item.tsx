import { Tooltip } from '@/components/ui';
import { Activity, FileCode2, Layers3, UserRound } from 'lucide-react';
import type { JobResponse } from '@/shared/api';
import { jobTypeLabel, runtimeModeLabel } from '@/shared/domain/job-labels';
import { splitJobTags } from '@/features/development/components/job-ops-view-cells';

type JobTreeItemProps = {
  active: boolean;
  job: JobResponse;
  level: number;
  onContextMenu: (event: React.MouseEvent, job: JobResponse) => void;
  onDragEnd: () => void;
  onDragStart: (event: React.DragEvent, job: JobResponse) => void;
  onSelect: (job: JobResponse) => void;
};

export function JobTreeItem({
  active,
  job,
  level,
  onContextMenu,
  onDragEnd,
  onDragStart,
  onSelect,
}: JobTreeItemProps) {
  const statusMeta = getJobStatusMeta(job.status);
  const tags = splitJobTags(job.jobTags);
  const creatorName = job.creatorName?.trim() || (job.createdBy ? `用户 #${job.createdBy}` : '未知');
  const runtimeMode = runtimeModeLabel(job.runtimeMode);
  const RuntimeModeIcon = job.runtimeMode === 'BATCH' ? Layers3 : Activity;
  const runtimeModeClass = job.runtimeMode === 'BATCH'
    ? active ? 'border-white/35 bg-white/15 text-white' : 'border-amber-200 bg-amber-50 text-amber-700'
    : active ? 'border-white/35 bg-white/15 text-white' : 'border-sky-200 bg-sky-50 text-sky-700';

  return (
    <div
      className="group relative min-w-0"
      onContextMenu={(event) => onContextMenu(event, job)}
    >
      <button
        type="button"
        draggable={Boolean(job.id)}
        onClick={() => onSelect(job)}
        onDragStart={(event) => onDragStart(event, job)}
        onDragEnd={onDragEnd}

        className={`flex h-16 w-full min-w-0 items-start gap-1.5 overflow-hidden rounded-lg border py-1 pr-8 text-left transition ${
          active ? 'border-primary bg-primary text-white shadow-sm' : 'border-border-subtle bg-white hover:border-primary/20 hover:shadow-sm'
        }`}
        style={{ paddingLeft: `${12 + level * 14}px` }}
      >
        <FileCode2 className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${active ? 'text-white' : 'text-primary'}`} />
        <span className="grid min-w-0 flex-1 grid-rows-[18px_16px_14px] gap-y-[3px]">
          <span className="flex min-w-0 items-center justify-between gap-2">
            <span className="block min-w-0 flex-1 truncate text-[12px] font-bold leading-[18px]">{job.jobName || '-'}</span>
            <span className={`inline-flex shrink-0 items-center gap-1.5 text-[10px] font-semibold ${active ? 'text-white/80' : 'text-muted-foreground'}`}>
              <span className="truncate">{jobTypeLabel(job.jobType)}</span>
              {runtimeMode !== '-' ? (
                <Tooltip asChild content={runtimeModeLabel(job.runtimeMode, 'long')}><span
                  className={`inline-flex h-4 w-4 items-center justify-center rounded-full border ${runtimeModeClass}`}

                >
                  <RuntimeModeIcon className="h-3 w-3" />
                </span></Tooltip>
              ) : null}
              <Tooltip asChild content={statusMeta.label}><span
                className={`h-1.5 w-1.5 rounded-full ${active ? statusMeta.activeDotClass : statusMeta.dotClass}`}

              /></Tooltip>
            </span>
          </span>
          <span className="flex h-4 min-w-0 items-center gap-1 overflow-hidden">
            {tags.length ? (
              <Tooltip asChild content={`标签：${tags.join(' / ')}`}><span className="flex min-w-0 items-center gap-1 overflow-hidden">
                {tags.map((tag) => (
                  <span
                    key={tag}
                    className={`max-w-[76px] shrink-0 truncate rounded border px-1 py-0 text-[9px] font-semibold leading-3 ${active
                      ? 'border-white/25 bg-white/10 text-white/85'
                      : 'border-slate-200 bg-slate-50 text-slate-500'}`}
                  >
                    {tag}
                  </span>
                ))}
              </span></Tooltip>
            ) : <span className={`text-[9px] leading-3 ${active ? 'text-white/50' : 'text-slate-400'}`}>暂无标签</span>}
          </span>
          <span className="flex min-w-0 items-center gap-2 text-[10px] leading-[14px]">
            {job.description ? (
              <Tooltip asChild content={job.description}><span className={`min-w-0 flex-1 truncate ${active ? 'text-white/65' : 'text-muted-foreground'}`}>
                {job.description}
              </span></Tooltip>
            ) : <span className={`min-w-0 flex-1 truncate ${active ? 'text-white/50' : 'text-slate-400'}`}>暂无描述</span>}
            <Tooltip asChild content={`创建人：${creatorName}`}><span className={`flex max-w-[45%] shrink-0 items-center gap-1 truncate ${active ? 'text-white/70' : 'text-slate-500'}`}>
              <UserRound aria-hidden="true" className="h-3 w-3 shrink-0 opacity-70" />
              <span className="truncate font-semibold">{creatorName}</span>
            </span></Tooltip>
          </span>
        </span>
      </button>
      <Tooltip asChild content="作业操作"><button
        type="button"
        aria-label={`打开${job.jobName || ''}作业操作`}

        onClick={(event) => {
          event.stopPropagation();
          onContextMenu(event, job);
        }}
        className={`absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-md transition ${
          active
            ? 'bg-white/15 text-white hover:bg-white/25'
            : 'bg-white text-slate-500 hover:bg-slate-100 hover:text-foreground'
        }`}
      >
        <span className="text-base font-black leading-none">⋮</span>
      </button></Tooltip>
    </div>
  );
}

function getJobStatusMeta(status?: string) {
  if (status === 'SUBMITTING') {
    return {
      label: '提交中',
      dotClass: 'bg-amber-500',
      activeDotClass: 'bg-white',
    };
  }

  if (status === 'RUNNING') {
    return {
      label: '运行中',
      dotClass: 'bg-emerald-500',
      activeDotClass: 'bg-white',
    };
  }

  if (status === 'FAILED' || status === 'ERROR') {
    return {
      label: '失败',
      dotClass: 'bg-rose-500',
      activeDotClass: 'bg-white',
    };
  }

  if (status === 'FINISHED') {
    return {
      label: '已完成',
      dotClass: 'bg-sky-500',
      activeDotClass: 'bg-white',
    };
  }

  if (status === 'CANCELED' || status === 'STOPPED') {
    return {
      label: '已停止',
      dotClass: 'bg-zinc-400',
      activeDotClass: 'bg-white/90',
    };
  }

  if (status === 'CREATED' || status === 'PENDING') {
    return {
      label: '未启动',
      dotClass: 'bg-amber-500',
      activeDotClass: 'bg-white',
    };
  }

  return {
    label: status || '未知状态',
    dotClass: 'bg-zinc-300',
    activeDotClass: 'bg-white/80',
  };
}
