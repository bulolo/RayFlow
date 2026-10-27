'use client';

import { Link2 } from 'lucide-react';
import type { JobResponse } from '@/shared/api';

export function JobReferencesPanel({ job }: { job: JobResponse | null }) {
  const workflowNames = job?.schedulerWorkflowNames ?? [];

  return (
    <section className="rounded-xl border border-border-subtle bg-white p-4 shadow-card">
      <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-3">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
          <Link2 className="h-3.5 w-3.5 text-violet-600" />
          调度工作流
        </div>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">{workflowNames.length}</span>
      </div>
      {workflowNames.length ? (
        <ul className="mt-3 space-y-2">
          {workflowNames.map((name) => (
            <li key={name} className="rounded-lg border border-border-subtle bg-slate-50/70 px-3 py-2 text-xs font-semibold text-slate-700">
              {name}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 rounded-lg border border-dashed border-border-subtle px-3 py-4 text-center text-xs font-medium text-slate-400">
          当前没有调度工作流引用此作业
        </p>
      )}
    </section>
  );
}
