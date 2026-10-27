'use client';

import { Button, Modal } from '@/components/ui';
import { useListJobLineage, useRebuildJobLineage, type JobLineageResponse } from '@/shared/api';
import { toast } from '@/lib/toast';
import { getErrorMessage } from '@/lib/error-message';
import { useWorkspacePermissions, hasWorkspacePermission } from '@/shared/auth/workspace-permissions';
import { ArrowDown, ArrowRight, ArrowUp, GitBranch, Loader2, RefreshCw, Search } from 'lucide-react';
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
  const rebuild = useRebuildJobLineage();
  const workspacePermissions = useWorkspacePermissions();
  const canRebuild = hasWorkspacePermission(workspacePermissions.data, 'flink-job:update');
  const [selectedTable, setSelectedTable] = useState('');
  const [searchText, setSearchText] = useState('');
  const edges = useMemo(() => (query.data ?? []).filter(
    (edge): edge is Edge => Boolean(edge.sourceTable && edge.targetTable),
  ), [query.data]);
  const tables = useMemo(() => [...new Set(edges.flatMap((edge) => [edge.sourceTable, edge.targetTable]))].sort(), [edges]);
  const jobsByTable = useMemo(() => {
    const names = new Map<string, Set<string>>();
    edges.forEach((edge) => {
      const name = edge.jobName || `作业 #${edge.jobId}`;
      [edge.sourceTable, edge.targetTable].forEach((table) => {
        const tableJobs = names.get(table) ?? new Set<string>();
        tableJobs.add(name);
        names.set(table, tableJobs);
      });
    });
    return new Map([...names].map(([table, values]) => [table, [...values].sort()]));
  }, [edges]);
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

  const handleRebuild = async () => {
    try {
      const result = await rebuild.mutateAsync();
      await query.refetch();
      toast.success(`已处理 ${result.processedJobCount ?? 0} 个 Flink SQL 作业，生成 ${result.relationCount ?? 0} 条血缘关系`);
    } catch (error) {
      toast.error(getErrorMessage(error, '生成 Flink SQL 作业血缘失败'));
    }
  };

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
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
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
            <Button type="button" variant="secondary" className="mt-3 w-full justify-center" disabled={!canRebuild || rebuild.isPending} onClick={handleRebuild} title={canRebuild ? '重新提取当前工作空间所有 Flink SQL 作业的表关系' : '需要 flink-job:update 权限'}>
              {rebuild.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
              {rebuild.isPending ? '正在生成全部血缘…' : '一键生成全部 Flink SQL 作业血缘'}
            </Button>
            {!canRebuild ? <p className="mt-2 text-[10px] leading-4 text-slate-400">需要作业编辑权限才能生成血缘</p> : null}
          </div>
          <div className="min-h-0 flex-1 overflow-auto p-2">
            {visibleTables.map((table) => {
              const inputCount = edges.filter((edge) => edge.targetTable === table).length;
              const outputCount = edges.filter((edge) => edge.sourceTable === table).length;
              const tableJobs = jobsByTable.get(table) ?? [];
              const active = table === selectedTable;
              return <button key={table} type="button" onClick={() => setSelectedTable(table)} aria-pressed={active} className={`mb-1 w-full rounded-lg border px-3 py-2.5 text-left transition ${active ? 'border-violet-200 bg-white shadow-sm ring-1 ring-violet-100' : 'border-transparent hover:border-border-subtle hover:bg-white'}`}>
                <div className={`break-all font-mono text-xs leading-5 ${active ? 'font-bold text-violet-900' : 'font-medium text-slate-700'}`}>{table}</div>
                <div className="mt-1.5 flex gap-3 text-[10px] font-semibold text-slate-400"><span>上游 {inputCount}</span><span>下游 {outputCount}</span></div>
                <div title={tableJobs.join('、')} className="mt-1 truncate text-[10px] leading-4 text-slate-500">作业：{tableJobs.slice(0, 2).join('、') || '未知'}{tableJobs.length > 2 ? ` +${tableJobs.length - 2}` : ''}</div>
              </button>;
            })}
            {!visibleTables.length ? <p className="px-3 py-8 text-center text-xs text-slate-400">没有匹配的表</p> : null}
          </div>
        </aside>

        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-white">
          {query.isLoading ? <div className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />正在读取已保存的血缘关系…</div>
            : query.error ? <div className="m-6 rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700">读取 SQL 血缘失败，请稍后重试。</div>
            : !tables.length ? <div className="m-6 flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-slate-50 text-center">
            <GitBranch className="h-9 w-9 text-slate-300" />
            <p className="mt-3 text-sm font-semibold text-slate-600">还没有已保存的 Flink SQL 表关系</p>
            <p className="mt-1 max-w-lg text-xs leading-5 text-slate-400">点击左侧按钮扫描当前工作空间的 Flink SQL 作业并生成关系。后续作业保存时也会自动更新血缘。</p>
          </div> : <>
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
              <section className="rounded-2xl border border-border-subtle bg-slate-50/70 p-4 sm:p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-bold text-slate-800">直接流向</div>
                  <div className="text-[11px] text-slate-400">上游输入 <span className="font-bold text-sky-700">{upstream.length}</span><span className="mx-2">·</span>下游输出 <span className="font-bold text-emerald-700">{downstream.length}</span></div>
                </div>
                <div className="grid items-stretch gap-2 md:grid-cols-[minmax(0,1fr)_32px_minmax(0,1.15fr)_32px_minmax(0,1fr)]">
                  <div className="min-w-0 rounded-xl border border-sky-200 bg-white p-3">
                    <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold text-sky-800"><ArrowUp className="h-3.5 w-3.5" />上游输入表</div>
                    {upstream.length ? <ul className="max-h-56 space-y-2 overflow-auto">{upstream.map((edge, index) => <li key={`up-${edge.jobId}-${edge.statementIndex}-${edge.sourceTable}-${index}`} className="rounded-lg bg-sky-50 px-2.5 py-2">
                      <div className="break-all font-mono text-[11px] font-semibold leading-4 text-sky-950">{edge.sourceTable}</div>
                      <div className="mt-1 break-words text-[10px] text-slate-500">作业：{edge.jobName || `#${edge.jobId}`}</div>
                    </li>)}</ul> : <p className="rounded-lg border border-dashed border-sky-100 px-2 py-5 text-center text-[10px] leading-4 text-slate-400">没有直接上游表</p>}
                  </div>
                  <div className="flex items-center justify-center text-violet-400"><ArrowRight className="h-5 w-5 rotate-90 md:rotate-0" /></div>
                  <div className="flex min-w-0 flex-col justify-center rounded-xl border-2 border-violet-300 bg-violet-50 px-4 py-5 text-center shadow-sm">
                    <span className="mx-auto mb-2 flex h-8 w-8 items-center justify-center rounded-lg bg-white text-violet-700 shadow-sm"><GitBranch className="h-4 w-4" /></span>
                    <span className="break-all font-mono text-xs font-bold leading-5 text-violet-950">{selectedTable}</span>
                    <span className="mt-1 text-[10px] font-semibold text-violet-600">当前选中表</span>
                  </div>
                  <div className="flex items-center justify-center text-violet-400"><ArrowRight className="h-5 w-5 rotate-90 md:rotate-0" /></div>
                  <div className="min-w-0 rounded-xl border border-emerald-200 bg-white p-3">
                    <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold text-emerald-800"><ArrowDown className="h-3.5 w-3.5" />下游输出表</div>
                    {downstream.length ? <ul className="max-h-56 space-y-2 overflow-auto">{downstream.map((edge, index) => <li key={`down-${edge.jobId}-${edge.statementIndex}-${edge.targetTable}-${index}`} className="rounded-lg bg-emerald-50 px-2.5 py-2">
                      <div className="break-all font-mono text-[11px] font-semibold leading-4 text-emerald-950">{edge.targetTable}</div>
                      <div className="mt-1 break-words text-[10px] text-slate-500">作业：{edge.jobName || `#${edge.jobId}`}</div>
                    </li>)}</ul> : <p className="rounded-lg border border-dashed border-emerald-100 px-2 py-5 text-center text-[10px] leading-4 text-slate-400">没有直接下游表</p>}
                  </div>
                </div>
              </section>

              <section>
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-violet-900"><GitBranch className="h-4 w-4" />涉及的完整血缘路径</div>
                  <span className="text-[11px] text-slate-400">沿上游和下游表递归连接</span>
                </div>
                {pathEdges.length ? <ul className="grid gap-2 xl:grid-cols-2">{pathEdges.map((edge, index) => <li key={`path-${edge.jobId}-${edge.statementIndex}-${edge.sourceTable}-${edge.targetTable}-${index}`} className={`rounded-xl border p-3 ${edge.sourceTable === selectedTable || edge.targetTable === selectedTable ? 'border-violet-200 bg-violet-50/50' : 'border-border-subtle bg-white'}`}>
                  <div className="grid grid-cols-[minmax(0,1fr)_28px_minmax(0,1fr)] items-center gap-2">
                    <div className="min-w-0 rounded-lg border border-sky-100 bg-sky-50 px-2.5 py-2 font-mono text-[10px] leading-4 text-sky-900"><div className="mb-1 text-[9px] font-bold uppercase tracking-wide text-sky-500">上游</div><div className="break-all">{edge.sourceTable}</div></div>
                    <ArrowRight className="h-4 w-4 justify-self-center text-violet-400" />
                    <div className="min-w-0 rounded-lg border border-emerald-100 bg-emerald-50 px-2.5 py-2 font-mono text-[10px] leading-4 text-emerald-900"><div className="mb-1 text-[9px] font-bold uppercase tracking-wide text-emerald-600">下游</div><div className="break-all">{edge.targetTable}</div></div>
                  </div>
                  <div className="mt-2 flex items-center gap-1.5 border-t border-border-subtle pt-2 text-[10px] text-slate-500"><GitBranch className="h-3 w-3 shrink-0 text-violet-500" /><span className="truncate">Flink SQL 作业：{edge.jobName || `#${edge.jobId}`}</span></div>
                </li>)}</ul> : <p className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-xs text-slate-400">该表目前没有已保存的上下游关系</p>}
              </section>
            </div>
          </div>
          </>}
        </main>
      </div>
  </Modal>;
}
