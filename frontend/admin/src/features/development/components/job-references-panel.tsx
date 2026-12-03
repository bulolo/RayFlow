'use client';

import { ArrowDown, Database, ExternalLink, GitBranch, Layers3, Workflow } from 'lucide-react';
import Link from 'next/link';
import { formatBackendUtcDateTime } from '@/lib/date';
import type { JobResponse, JobWorkflowReference } from '@/shared/api';
import { hasWorkspacePermission, useWorkspacePermissions } from '@/shared/auth/workspace-permissions';
import { buildSchedulerWorkspaceUrl } from '@/shared/domain/scheduler-workspace-navigation';

function TableGroup({ title, tables, tone }: { title: string; tables: string[]; tone: 'blue' | 'green' }) {
  const toneClass = tone === 'blue'
    ? 'border-sky-200 bg-sky-50 text-sky-800'
    : 'border-emerald-200 bg-emerald-50 text-emerald-800';
  return <div className="rounded-xl border border-border-subtle bg-white p-3">
    <div className="mb-2.5 flex items-center justify-between gap-2">
      <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600"><Database className="h-3.5 w-3.5 text-slate-400" />{title}</div>
      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${toneClass}`}>{tables.length}</span>
    </div>
    {tables.length ? <ul className="space-y-1.5">{tables.map((table) => <li key={table} className={`break-all rounded-lg border px-2.5 py-2 font-mono text-[10px] leading-4 ${toneClass}`}>{table}</li>)}</ul>
      : <p className="rounded-lg border border-dashed border-border-subtle px-2.5 py-3 text-center text-[10px] leading-4 text-slate-400">没有识别到{title}</p>}
  </div>;
}

export function JobReferencesPanel({ job }: { job: JobResponse | null }) {
  const permissions = useWorkspacePermissions();
  const canReadScheduler = hasWorkspacePermission(permissions.data, 'scheduler:read');
  const workflows: JobWorkflowReference[] = job?.schedulerWorkflowReferences
    ?? job?.schedulerWorkflowNames?.map((workflowName) => ({ workflowName }))
    ?? [];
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
        <span className="rounded-full bg-amber-50 px-2 py-1 text-[10px] font-bold text-amber-700">{workflows.length} 个</span>
      </header>
      <div className="p-3">
        {workflows.length ? <ul className="space-y-2">{workflows.map(({ workflowId, workflowName, cron, period, status, nextRunTime }) => {
          const schedule = cron?.trim();
          return (
            <li key={workflowId ?? workflowName} className="rounded-lg border border-amber-100 bg-amber-50/50">
              {workflowId && canReadScheduler ? <>
                <Link
                  href={buildSchedulerWorkspaceUrl('/scheduler', '', 'designer', workflowId)}
                  target="_blank"
                  rel="noopener"
                  className="flex items-start gap-2 rounded-lg px-2.5 py-2.5 text-xs font-semibold leading-5 text-primary hover:bg-amber-100/60 focus-visible:outline-primary"
                  title="在新标签页打开任务调度"
                >
                  <Workflow className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
                  <span className="min-w-0 flex-1 break-words">{workflowName}</span>
                  <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </Link>
                <div className="space-y-0.5 px-2.5 pb-2.5 pl-8 text-[11px] leading-4 text-slate-600">
                  <div className="break-words">{schedule ? period?.trim() || schedule : '仅手动运行'}</div>
                  {schedule ? (
                    <div>下次调度：{status === 'PAUSED' ? '已暂停' : nextRunTime ? formatBackendUtcDateTime(nextRunTime) : '暂无'}</div>
                  ) : null}
                </div>
              </> : (
                <span className="block break-words px-2.5 py-2.5 text-xs font-semibold leading-5 text-slate-700">{workflowName}</span>
              )}
            </li>
          );
        })}</ul> : <div className="rounded-lg border border-dashed border-border-subtle px-3 py-5 text-center">
          <p className="text-[11px] font-medium text-slate-500">没有工作流引用此作业</p>
          <p className="mt-1 text-[10px] text-slate-400">在任务调度中添加作业节点后会显示在这里</p>
        </div>}
      </div>
    </section>
  </div>;
}
