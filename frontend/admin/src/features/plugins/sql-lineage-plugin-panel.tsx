'use client';

import { useListJobLineage } from '@/shared/api';
import { GitBranch, Loader2 } from 'lucide-react';

export function SqlLineagePluginPanel() {
  const query = useListJobLineage();
  const edges = query.data ?? [];
  const tables = [...new Set(edges.flatMap((edge) => [edge.sourceTable, edge.targetTable]).filter(Boolean))].sort();

  return <section className="mt-5 rounded-xl border border-border bg-slate-50/70 p-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h4 className="flex items-center gap-2 text-sm font-bold text-slate-800"><GitBranch className="h-4 w-4 text-violet-600" />工作空间 SQL 表血缘</h4>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">关系在 Flink SQL 作业保存时提取；同名表会自动连接不同作业的输入和输出。</p>
      </div>
      {!query.isLoading && !query.error ? <div className="flex gap-2 text-[11px] font-semibold">
        <span className="rounded-full bg-white px-2.5 py-1 text-slate-600">{tables.length} 张表</span>
        <span className="rounded-full bg-violet-50 px-2.5 py-1 text-violet-700">{edges.length} 条关系</span>
      </div> : null}
    </div>
    {query.isLoading ? <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />正在读取已保存的血缘关系…</div>
      : query.error ? <p className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-3 text-xs text-rose-700">读取 SQL 血缘失败，请稍后重试。</p>
      : edges.length ? <div className="mt-4 max-h-[52vh] overflow-auto rounded-lg border border-border bg-white">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 bg-slate-100 text-[10px] font-bold uppercase tracking-wide text-slate-500">
            <tr><th className="px-3 py-2">上游表</th><th className="w-8 px-1 py-2 text-center">流向</th><th className="px-3 py-2">下游表</th><th className="px-3 py-2">Flink SQL 作业</th></tr>
          </thead>
          <tbody>{edges.map((edge, index) => <tr key={`${edge.jobId}-${edge.statementIndex}-${edge.sourceTable}-${edge.targetTable}-${index}`} className="border-t border-border-subtle hover:bg-violet-50/40">
            <td className="max-w-[260px] px-3 py-2 font-mono text-[11px] text-sky-900">{edge.sourceTable}</td>
            <td className="px-1 py-2 text-center font-bold text-violet-500">→</td>
            <td className="max-w-[260px] px-3 py-2 font-mono text-[11px] text-emerald-900">{edge.targetTable}</td>
            <td className="max-w-[220px] px-3 py-2 text-slate-500">{edge.jobName || `作业 #${edge.jobId}`}</td>
          </tr>)}</tbody>
        </table>
      </div> : <div className="mt-4 rounded-lg border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">还没有已保存的 Flink SQL 表关系。保存包含 INSERT 写入或 CTAS 建表语句的 SQL 作业后，关系会显示在这里。</div>}
  </section>;
}
