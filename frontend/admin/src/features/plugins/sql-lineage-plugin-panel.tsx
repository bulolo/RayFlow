'use client';

import { Modal } from '@/components/ui';
import { useListJobLineage, type JobLineageResponse } from '@/shared/api';
import { ArrowDown, ArrowUp, GitBranch, Loader2, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

type Edge = JobLineageResponse & { sourceTable: string; targetTable: string };

function collectPathEdges(selectedTable: string, edges: Edge[]) {
  const included = new Set<number>();
  const walk = (table: string, upstream: boolean, visitedTables: Set<string>) => {
    edges.forEach((edge, index) => {
      const matches = upstream ? edge.targetTable === table : edge.sourceTable === table;
      if (!matches) return;
      included.add(index);
      const nextTable = upstream ? edge.sourceTable : edge.targetTable;
      if (!visitedTables.has(nextTable)) {
        visitedTables.add(nextTable);
        walk(nextTable, upstream, visitedTables);
      }
    });
  };
  walk(selectedTable, true, new Set([selectedTable]));
  walk(selectedTable, false, new Set([selectedTable]));
  return edges.filter((_, index) => included.has(index));
}

export function SqlLineagePluginPanel({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const query = useListJobLineage({ query: { enabled: open } });
  const [selectedTable, setSelectedTable] = useState('');
  const [searchText, setSearchText] = useState('');
  const edges = useMemo(() => (query.data ?? []).filter(
    (edge): edge is Edge => Boolean(edge.sourceTable && edge.targetTable),
  ), [query.data]);
  const tables = useMemo(() => [...new Set(edges.flatMap((edge) => [edge.sourceTable, edge.targetTable]))].sort(), [edges]);
  const visibleTables = useMemo(() => {
    const keyword = searchText.trim().toLocaleLowerCase();
    return keyword ? tables.filter((table) => table.toLocaleLowerCase().includes(keyword)) : tables;
  }, [searchText, tables]);

  useEffect(() => {
    if (!tables.length) {
      setSelectedTable('');
      return;
    }
    if (!selectedTable || !tables.includes(selectedTable)) setSelectedTable(tables[0]);
  }, [selectedTable, tables]);

  const upstream = edges.filter((edge) => edge.targetTable === selectedTable);
  const downstream = edges.filter((edge) => edge.sourceTable === selectedTable);
  const pathEdges = selectedTable ? collectPathEdges(selectedTable, edges) : [];

  return <Modal
    open={open}
    onOpenChange={onOpenChange}
    title="Flink SQL 血缘"
    description="按保存时提取的 SQL 表关系查看上游、下游与完整流向。"
    size="fullscreen"
    showFooter={false}
    bodyClassName="flex min-h-0 flex-1 flex-col overflow-hidden p-0"
    className="h-[94vh] max-h-[94vh] max-w-[98vw]"
  >
    {query.isLoading ? <div className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />正在读取已保存的血缘关系…</div>
      : query.error ? <div className="m-6 rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700">读取 SQL 血缘失败，请稍后重试。</div>
      : !tables.length ? <div className="m-6 flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-slate-50 text-center">
        <GitBranch className="h-9 w-9 text-slate-300" />
        <p className="mt-3 text-sm font-semibold text-slate-600">还没有已保存的 Flink SQL 表关系</p>
        <p className="mt-1 max-w-lg text-xs leading-5 text-slate-400">保存包含 INSERT 写入或 CTAS 建表语句的 SQL 作业后，关系会显示在这里；已有作业需要保存一次以提取血缘。</p>
      </div> : <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <aside className="flex min-h-0 shrink-0 flex-col border-b border-border-subtle bg-slate-50/70 lg:w-[320px] lg:border-b-0 lg:border-r">
          <div className="border-b border-border-subtle p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="text-sm font-bold text-slate-800">表目录</div>
              <span className="rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-500">{tables.length} 张表</span>
            </div>
            <label className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="搜索表名" className="h-10 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-sm outline-none transition focus:border-violet-300 focus:ring-2 focus:ring-violet-100" />
            </label>
          </div>
          <div className="min-h-0 flex-1 overflow-auto p-2">
            {visibleTables.map((table) => {
              const inputCount = edges.filter((edge) => edge.targetTable === table).length;
              const outputCount = edges.filter((edge) => edge.sourceTable === table).length;
              const active = table === selectedTable;
              return <button key={table} type="button" onClick={() => setSelectedTable(table)} aria-pressed={active} className={`mb-1 w-full rounded-lg border px-3 py-2.5 text-left transition ${active ? 'border-violet-200 bg-white shadow-sm ring-1 ring-violet-100' : 'border-transparent hover:border-border-subtle hover:bg-white'}`}>
                <div className={`break-all font-mono text-xs leading-5 ${active ? 'font-bold text-violet-900' : 'font-medium text-slate-700'}`}>{table}</div>
                <div className="mt-1.5 flex gap-3 text-[10px] font-semibold text-slate-400"><span>上游 {inputCount}</span><span>下游 {outputCount}</span></div>
              </button>;
            })}
            {!visibleTables.length ? <p className="px-3 py-8 text-center text-xs text-slate-400">没有匹配的表</p> : null}
          </div>
        </aside>

        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-white">
          <div className="shrink-0 border-b border-border-subtle px-5 py-4 sm:px-7">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">当前选中表</div>
                <h3 className="mt-1 break-all font-mono text-base font-bold text-slate-900">{selectedTable}</h3>
              </div>
              <div className="flex gap-2 text-xs font-semibold">
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-sky-50 px-3 py-2 text-sky-800"><ArrowUp className="h-3.5 w-3.5" />上游 {upstream.length}</span>
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 text-emerald-800"><ArrowDown className="h-3.5 w-3.5" />下游 {downstream.length}</span>
                <span className="rounded-lg bg-violet-50 px-3 py-2 text-violet-800">关联路径 {pathEdges.length}</span>
              </div>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-auto p-5 sm:p-7">
            <div className="mx-auto max-w-6xl space-y-6">
              <section>
                <div className="mb-3 flex items-center gap-2 text-xs font-bold text-sky-900"><ArrowUp className="h-4 w-4" />直接上游</div>
                {upstream.length ? <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{upstream.map((edge, index) => <div key={`up-${edge.jobId}-${edge.statementIndex}-${edge.sourceTable}-${index}`} className="rounded-xl border border-sky-100 bg-sky-50/50 p-3">
                  <div className="break-all font-mono text-xs font-semibold leading-5 text-sky-950">{edge.sourceTable}</div>
                  <div className="mt-2 text-[11px] text-slate-500">由 {edge.jobName || `作业 #${edge.jobId}`} 写入当前表</div>
                </div>)}</div> : <p className="rounded-lg border border-dashed border-border px-4 py-5 text-xs text-slate-400">没有已保存的直接上游关系</p>}
              </section>

              <section>
                <div className="mb-3 flex items-center gap-2 text-xs font-bold text-emerald-900"><ArrowDown className="h-4 w-4" />直接下游</div>
                {downstream.length ? <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{downstream.map((edge, index) => <div key={`down-${edge.jobId}-${edge.statementIndex}-${edge.targetTable}-${index}`} className="rounded-xl border border-emerald-100 bg-emerald-50/50 p-3">
                  <div className="break-all font-mono text-xs font-semibold leading-5 text-emerald-950">{edge.targetTable}</div>
                  <div className="mt-2 text-[11px] text-slate-500">由 {edge.jobName || `作业 #${edge.jobId}`} 从当前表读取</div>
                </div>)}</div> : <p className="rounded-lg border border-dashed border-border px-4 py-5 text-xs text-slate-400">没有已保存的直接下游关系</p>}
              </section>

              <section>
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-violet-900"><GitBranch className="h-4 w-4" />涉及的完整血缘路径</div>
                  <span className="text-[11px] text-slate-400">沿上游和下游表递归连接</span>
                </div>
                {pathEdges.length ? <div className="overflow-hidden rounded-xl border border-border-subtle bg-white">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 bg-slate-100 text-[10px] font-bold uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">上游表</th><th className="w-12 px-1 py-3 text-center">流向</th><th className="px-4 py-3">下游表</th><th className="px-4 py-3">Flink SQL 作业</th></tr></thead>
                    <tbody>{pathEdges.map((edge, index) => <tr key={`path-${edge.jobId}-${edge.statementIndex}-${edge.sourceTable}-${edge.targetTable}-${index}`} className={`${edge.sourceTable === selectedTable || edge.targetTable === selectedTable ? 'bg-violet-50/50' : ''} border-t border-border-subtle hover:bg-slate-50`}>
                      <td className="max-w-[360px] break-all px-4 py-3 font-mono text-[11px] text-sky-900">{edge.sourceTable}</td>
                      <td className="px-1 py-3 text-center font-bold text-violet-500">→</td>
                      <td className="max-w-[360px] break-all px-4 py-3 font-mono text-[11px] text-emerald-900">{edge.targetTable}</td>
                      <td className="max-w-[260px] px-4 py-3 text-slate-500">{edge.jobName || `作业 #${edge.jobId}`}</td>
                    </tr>)}</tbody>
                  </table>
                </div> : <p className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-xs text-slate-400">该表目前没有已保存的上下游关系</p>}
              </section>
            </div>
          </div>
        </main>
      </div>}
  </Modal>;
}
