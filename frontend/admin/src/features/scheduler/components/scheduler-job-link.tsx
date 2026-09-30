import { FileCode2 } from 'lucide-react';
import { Tooltip } from '@/components/ui';

export function SchedulerJobLink({ jobId }: { jobId?: number }) {
  if (!jobId || !Number.isSafeInteger(jobId) || jobId < 1) return null;
  return <Tooltip asChild content="新窗口打开开发作业"><a
    href={`/development?view=develop&jobId=${jobId}`}
    target="_blank" rel="noopener noreferrer" aria-label="新窗口打开开发作业"
    onMouseDown={(event) => event.stopPropagation()}
    onClick={(event) => event.stopPropagation()}
    onDoubleClick={(event) => event.stopPropagation()}
    className="inline-flex h-6 items-center gap-1 rounded-md px-1 text-[10px] font-semibold text-primary transition-colors hover:bg-primary/8"
  ><FileCode2 className="h-3.5 w-3.5" />作业</a></Tooltip>;
}
