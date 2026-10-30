'use client';

import { ArrowDown, Database, GitBranch, Layers3, Workflow } from 'lucide-react';
import type { JobResponse } from '@/shared/api';

function TableGroup({ title, tables, tone }: { title: string; tables: string[]; tone: 'blue' | 'green' }) {
  const toneClass = tone === 'blue'
    ? 'border-sky-200 bg-sky-50 text-sky-800'
    : 'border-emerald-200 bg-emerald-50 text-emerald-800';
  return <div className="rounded-xl border border-border-subtle bg-white p-3">
    <div className="mb-2.5 flex items-center justify-between gap-2">
      <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600"><Database className="h-3.5 w-3.5 text-slate-400" />{title}</div>
      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${toneClass}`}>{tables.length}</span>
    </div>
    {tables.length ? <ul className="space-y-1.5">{tables.map((table) => <li key={table} title={table} className={`break-all rounded-lg border px-2.5 py-2 font-mono text-[10px] leading-4 ${toneClass}`}>{table}</li>)}</ul>
      : <p className="rounded-lg border border-dashed border-border-subtle px-2.5 py-3 text-center text-[10px] leading-4 text-slate-400">没有识别到{title}</p>}
  </div>;
}

export function JobReferencesPanel({ job }: { job: JobResponse | null }) {
  const workflowNames = job?.schedulerWorkflowNames ?? [];
  const sources = job?.lineageSources ?? [];
  const targets = job?.lineageTargets ?? [];
  const isFlinkSql = job?.jobType === 'SQL';

  return <div className="space-y-4">
    {isFlinkSql ? <section className="overflow-hidden rounded-xl border border-border-subtle bg-slate-50/70 shadow-sm">
      <header className="flex items-center justify-between gap-3 border-b border-border-subtle bg-white px-3.5 py-3">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-violet-50 text-violet-700"><GitBranch className="h-3.5 w-3.5" /></div>
          <div>
            <h3 className="text-xs font-bold text-slate-800">SQL 表血缘</h3>
            <p className="mt-0.5 text-[10px] text-slate-400">当前已保存草稿 SQL 的关系；运行以发布版本为准</p>
          </div>
        </div>
        <div className="flex gap-1 text-[10px] font-bold"><span className="rounded-full bg-sky-50 px-2 py-1 text-sky-700">上游 {sources.length}</span><span className="rounded-full bg-emerald-50 px-2 py-1 text-emerald-700">下游 {targets.length}</span></div>
      </header>

      <div className="space-y-2.5 p-3">
        <TableGroup title="上游输入表" tables={sources} tone="blue" />
        <div className="flex justify-center text-slate-300" aria-hidden="true"><ArrowDown className="h-4 w-4" /></div>
        <div className="rounded-xl border border-violet-200 bg-violet-50 px-3 py-2.5 text-center">
          <div className="mx-auto mb-1.5 flex h-7 w-7 items-center justify-center rounded-lg bg-white text-violet-700 shadow-sm"><Layers3 className="h-3.5 w-3.5" /></div>
          <div className="break-words text-xs font-bold leading-5 text-violet-950">{job?.jobName || '当前 Flink SQL 作业'}</div>
          <div className="mt-0.5 text-[10px] font-medium text-violet-600">当前作业</div>
        </div>
        <div className="flex justify-center text-slate-300" aria-hidden="true"><ArrowDown className="h-4 w-4" /></div>
        <TableGroup title="下游输出表" tables={targets} tone="green" />
      </div>
    </section> : null}

    <section className="overflow-hidden rounded-xl border border-border-subtle bg-white shadow-sm">
      <header className="flex items-center justify-between gap-3 border-b border-border-subtle px-3.5 py-3">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-50 text-amber-700"><Workflow className="h-3.5 w-3.5" /></div>
          <div>
            <h3 className="text-xs font-bold text-slate-800">调度工作流引用</h3>
            <p className="mt-0.5 text-[10px] text-slate-400">包含当前作业节点的工作流</p>
          </div>
        </div>
        <span className="rounded-full bg-amber-50 px-2 py-1 text-[10px] font-bold text-amber-700">{workflowNames.length} 个</span>
      </header>
      <div className="p-3">
        {workflowNames.length ? <ul className="space-y-2">{workflowNames.map((name) => <li key={name} className="flex min-w-0 items-start gap-2 rounded-lg border border-amber-100 bg-amber-50/50 px-2.5 py-2.5">
          <Workflow className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
          <span className="break-words text-xs font-semibold leading-5 text-slate-700">{name}</span>
        </li>)}</ul> : <div className="rounded-lg border border-dashed border-border-subtle px-3 py-5 text-center">
          <p className="text-[11px] font-medium text-slate-500">没有工作流引用此作业</p>
          <p className="mt-1 text-[10px] text-slate-400">在任务调度中添加作业节点后会显示在这里</p>
        </div>}
      </div>
    </section>
  </div>;
}
