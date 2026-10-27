'use client';

import { Link2 } from 'lucide-react';
import type { JobResponse } from '@/shared/api';

export function JobReferencesPanel({ job }: { job: JobResponse | null }) {
  const workflowNames = job?.schedulerWorkflowNames ?? [];
  const sources = job?.lineageSources ?? [];
  const targets = job?.lineageTargets ?? [];
  const isFlinkSql = job?.jobType === 'SQL';

  return (
    <section className="rounded-xl border border-border-subtle bg-white p-4 shadow-card">
      <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-3">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
          <Link2 className="h-3.5 w-3.5 text-violet-600" />
          作业引用关系
        </div>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">{workflowNames.length}</span>
      </div>
      {isFlinkSql ? <div className="mt-4 space-y-3">
        <div className="text-xs font-bold text-slate-600">Flink SQL 表血缘</div>
        <div>
          <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-400">上游表 · 读取</div>
          {sources.length ? <ul className="space-y-1.5">{sources.map((table) => <li key={table} className="rounded-md border border-sky-100 bg-sky-50/60 px-2.5 py-2 font-mono text-[11px] text-sky-900">{table}</li>)}</ul> : <p className="text-xs text-slate-400">未识别到 SQL 上游表</p>}
        </div>
        <div>
          <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-400">下游表 · 写入</div>
          {targets.length ? <ul className="space-y-1.5">{targets.map((table) => <li key={table} className="rounded-md border border-emerald-100 bg-emerald-50/60 px-2.5 py-2 font-mono text-[11px] text-emerald-900">{table}</li>)}</ul> : <p className="text-xs text-slate-400">未识别到 SQL 下游表</p>}
        </div>
      </div> : null}
      <div className="mt-4 border-t border-border-subtle pt-3">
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
      </div>
    </section>
  );
}
