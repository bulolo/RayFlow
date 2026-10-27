'use client';

import { useMemo, useRef, useState } from 'react';
import { useListJobLineage, type JobLineageResponse } from '@/shared/api';
import { AlertTriangle, ArrowRight, ListOrdered, Loader2, Move } from 'lucide-react';
import { Modal } from '@/components/ui';

type LineageEdge = JobLineageResponse & { sourceTable: string; targetTable: string };
type LineageJob = { id: number; name: string; status?: string; level: number; row: number; blocked: boolean };
type Dependency = { source: number; target: number; tables: string[] };

function lineagePathJobIds(selectedId: number, dependencies: Dependency[]) {
  const upstream = new Set([selectedId]);
  const downstream = new Set([selectedId]);
  let changed = true;
  while (changed) {
    changed = false;
    dependencies.forEach(({ source, target }) => {
      if (upstream.has(target) && !upstream.has(source)) {
        upstream.add(source);
        changed = true;
      }
      if (downstream.has(source) && !downstream.has(target)) {
        downstream.add(target);
        changed = true;
      }
    });
  }
  return new Set([...upstream, ...downstream]);
}

function jobSort(a: { id: number; name: string }, b: { id: number; name: string }) {
  return a.name.localeCompare(b.name) || a.id - b.id;
}

function deriveTopology(lineage: LineageEdge[]) {
  const jobsById = new Map<number, { id: number; name: string; status?: string }>();
  const sourcesByTable = new Map<string, Set<number>>();
  const targetsByTable = new Map<string, Set<number>>();
  lineage.forEach((edge) => {
    if (edge.jobId == null) return;
    const existing = jobsById.get(edge.jobId);
    jobsById.set(edge.jobId, {
      id: edge.jobId,
      name: existing?.name || edge.jobName || `作业 #${edge.jobId}`,
      status: edge.status ?? existing?.status,
    });
    const sourceIds = sourcesByTable.get(edge.sourceTable) ?? new Set<number>();
    sourceIds.add(edge.jobId);
    sourcesByTable.set(edge.sourceTable, sourceIds);
    const targetIds = targetsByTable.get(edge.targetTable) ?? new Set<number>();
    targetIds.add(edge.jobId);
    targetsByTable.set(edge.targetTable, targetIds);
  });

  const jobs = [...jobsById.values()].sort(jobSort);
  const outgoing = new Map<number, Set<number>>(jobs.map((job) => [job.id, new Set()]));
  const incomingCount = new Map<number, number>(jobs.map((job) => [job.id, 0]));
  const dependencyTables = new Map<string, Set<string>>();
  const allTables = new Set([...sourcesByTable.keys(), ...targetsByTable.keys()]);
  const unqualifiedTables = new Set([...allTables]
    .filter((table) => !table.includes('.'))
    .map((table) => table.toLowerCase()));
  const canonicalTable = (table: string) => {
    const leaf = table.split('.').at(-1) ?? table;
    return unqualifiedTables.has(leaf.toLowerCase()) ? leaf.toLowerCase() : table;
  };
  const writersByCanonicalTable = new Map<string, Set<number>>();
  const readersByCanonicalTable = new Map<string, Set<number>>();
  targetsByTable.forEach((jobIds, table) => {
    const key = canonicalTable(table);
    const writers = writersByCanonicalTable.get(key) ?? new Set<number>();
    jobIds.forEach((id) => writers.add(id));
    writersByCanonicalTable.set(key, writers);
  });
  sourcesByTable.forEach((jobIds, table) => {
    const key = canonicalTable(table);
    const readers = readersByCanonicalTable.get(key) ?? new Set<number>();
    jobIds.forEach((id) => readers.add(id));
    readersByCanonicalTable.set(key, readers);
  });
  writersByCanonicalTable.forEach((writerIds, table) => {
    const readerIds = readersByCanonicalTable.get(table) ?? new Set<number>();
    writerIds.forEach((writerId) => readerIds.forEach((readerId) => {
      if (writerId === readerId || outgoing.get(writerId)?.has(readerId)) {
        if (writerId !== readerId) dependencyTables.get(`${writerId}:${readerId}`)?.add(table);
        return;
      }
      outgoing.get(writerId)?.add(readerId);
      incomingCount.set(readerId, (incomingCount.get(readerId) ?? 0) + 1);
      dependencyTables.set(`${writerId}:${readerId}`, new Set([table]));
    }));
  });

  const ready = jobs.filter((job) => incomingCount.get(job.id) === 0);
  const ordered: number[] = [];
  const levels = new Map<number, number>(jobs.map((job) => [job.id, 0]));
  while (ready.length) {
    ready.sort(jobSort);
    const job = ready.shift()!;
    ordered.push(job.id);
    outgoing.get(job.id)?.forEach((nextId) => {
      levels.set(nextId, Math.max(levels.get(nextId) ?? 0, (levels.get(job.id) ?? 0) + 1));
      const remaining = (incomingCount.get(nextId) ?? 0) - 1;
      incomingCount.set(nextId, remaining);
      if (remaining === 0) ready.push(jobsById.get(nextId)!);
    });
  }

  const blockedIds = new Set(jobs.filter((job) => (incomingCount.get(job.id) ?? 0) > 0).map((job) => job.id));
  const lastLevel = ordered.length ? Math.max(...ordered.map((id) => levels.get(id) ?? 0)) : -1;
  blockedIds.forEach((id) => levels.set(id, lastLevel + 1));
  const rowsByLevel = new Map<number, number>();
  const nodes: LineageJob[] = jobs.map((job) => {
    const level = levels.get(job.id) ?? 0;
    const row = rowsByLevel.get(level) ?? 0;
    rowsByLevel.set(level, row + 1);
    return { ...job, level, row, blocked: blockedIds.has(job.id) };
  });
  const dependencies: Dependency[] = [...dependencyTables.entries()].map(([key, tables]) => {
    const [source, target] = key.split(':').map(Number);
    return { source, target, tables: [...tables].sort() };
  });

  return { nodes, dependencies, blockedCount: blockedIds.size, levelCount: Math.max(1, ...nodes.map((node) => node.level + 1)) };
}

const NODE_WIDTH = 260;
const NODE_HEIGHT = 112;
const COLUMN_GAP = 150;
const ROW_GAP = 68;
const LEFT = 64;
const TOP = 144;
const MIN_CANVAS_WIDTH = 2600;
const MIN_CANVAS_HEIGHT = 1600;

export function JobStartupOrderModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const dragRef = useRef<{ pointerId: number; x: number; y: number; left: number; top: number } | null>(null);
  const [selectedJobId, setSelectedJobId] = useState<number | null>(null);
  const lineageQuery = useListJobLineage({ query: { enabled: open, refetchInterval: 5000 } });
  const edges = useMemo(
    () => (lineageQuery.data ?? []).filter((edge): edge is LineageEdge => Boolean(edge.sourceTable && edge.targetTable)),
    [lineageQuery.data],
  );
  const fullTopology = useMemo(() => deriveTopology(edges), [edges]);
  const focusedJobIds = useMemo(
    () => selectedJobId == null ? null : lineagePathJobIds(selectedJobId, fullTopology.dependencies),
    [selectedJobId, fullTopology.dependencies],
  );
  const topology = useMemo(() => {
    if (!focusedJobIds) return fullTopology;
    const rowsByLevel = new Map<number, number>();
    const nodes = fullTopology.nodes
      .filter((node) => focusedJobIds.has(node.id))
      .map((node) => {
        const row = rowsByLevel.get(node.level) ?? 0;
        rowsByLevel.set(node.level, row + 1);
        return { ...node, row };
      });
    const dependencies = fullTopology.dependencies.filter(
      (edge) => focusedJobIds.has(edge.source) && focusedJobIds.has(edge.target),
    );
    return {
      nodes,
      dependencies,
      blockedCount: nodes.filter((node) => node.blocked).length,
      levelCount: Math.max(1, ...nodes.map((node) => node.level + 1)),
    };
  }, [fullTopology, focusedJobIds]);
  const nodesById = useMemo(() => new Map(topology.nodes.map((node) => [node.id, node])), [topology.nodes]);
  const selectedJobName = fullTopology.nodes.find((node) => node.id === selectedJobId)?.name;
  const maxRows = Math.max(1, ...topology.nodes.map((node) => node.row + 1));
  const contentWidth = LEFT * 2 + topology.levelCount * NODE_WIDTH + (topology.levelCount - 1) * COLUMN_GAP;
  const contentHeight = TOP * 2 + maxRows * NODE_HEIGHT + Math.max(0, maxRows - 1) * ROW_GAP;
  const canvasWidth = Math.max(MIN_CANVAS_WIDTH, contentWidth);
  const canvasHeight = Math.max(MIN_CANVAS_HEIGHT, contentHeight);
  const offsetX = Math.floor((canvasWidth - contentWidth) / 2);
  const offsetY = Math.floor((canvasHeight - contentHeight) / 2);
  const point = (node: LineageJob) => ({
    x: offsetX + LEFT + node.level * (NODE_WIDTH + COLUMN_GAP),
    y: offsetY + TOP + node.row * (NODE_HEIGHT + ROW_GAP),
  });

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="作业启动顺序"
      description="仅展示当前标记生成血缘且已有关系记录的作业；依赖层级由上游指向下游。"
      size="fullscreen"
      showFooter={false}
      bodyClassName="flex min-h-0 flex-1 flex-col overflow-hidden p-0"
      className="h-[96vh] max-h-[96vh] max-w-[98vw]"
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border-subtle bg-slate-50/80 px-5 py-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full bg-white px-3 py-1.5 font-semibold text-slate-700 shadow-sm">作业 {topology.nodes.length}</span>
          <span className="rounded-full bg-white px-3 py-1.5 font-semibold text-slate-700 shadow-sm">依赖 {topology.dependencies.length}</span>
          <span className="rounded-full bg-violet-50 px-3 py-1.5 font-semibold text-violet-800 shadow-sm">启动层级 {topology.levelCount}</span>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
          <span className="flex items-center gap-2"><ArrowRight className="h-3.5 w-3.5 text-violet-600" />上游作业先于下游作业启动</span>
          <span className="flex items-center gap-1.5"><Move className="h-3.5 w-3.5" />按住拖动平移画布</span>
          {selectedJobId == null ? <span>点击作业节点聚焦关联链路</span> : <span className="flex items-center gap-2 text-violet-700">仅显示「{selectedJobName ?? `作业 #${selectedJobId}`}」关联链路
            <button type="button" className="rounded border border-violet-200 bg-white px-2 py-1 font-semibold hover:bg-violet-50" onClick={() => setSelectedJobId(null)}>显示全部</button>
          </span>}
        </div>
      </div>

      {lineageQuery.isLoading ? (
        <div className="flex min-h-0 flex-1 items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />正在读取血缘并计算拓扑…</div>
      ) : lineageQuery.error ? (
        <div className="m-6 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">读取血缘关系失败，请关闭弹窗后重试。</div>
      ) : !topology.nodes.length ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground">
          <ListOrdered className="h-8 w-8 text-slate-300" />
          <p>当前没有包含作业的已保存血缘关系。</p>
          <p className="text-xs">请标记需要生成血缘的 SQL 作业，再点击“生成全部血缘”。</p>
        </div>
      ) : (
        <div
          className="min-h-0 flex-1 touch-none cursor-grab overflow-auto bg-slate-50/60 p-4 select-none active:cursor-grabbing sm:p-6"
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            dragRef.current = {
              pointerId: event.pointerId,
              x: event.clientX,
              y: event.clientY,
              left: event.currentTarget.scrollLeft,
              top: event.currentTarget.scrollTop,
            };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            const drag = dragRef.current;
            if (!drag || drag.pointerId !== event.pointerId) return;
            event.currentTarget.scrollLeft = drag.left - (event.clientX - drag.x);
            event.currentTarget.scrollTop = drag.top - (event.clientY - drag.y);
          }}
          onPointerUp={(event) => {
            if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null;
          }}
          onPointerCancel={() => { dragRef.current = null; }}
        >
          {topology.blockedCount ? (
            <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>有 {topology.blockedCount} 个作业处于循环依赖或受循环依赖阻塞的部分，已放在拓扑图末端并标红，无法给出完整启动顺序。</span>
            </div>
          ) : null}
          <div className="relative rounded-xl border border-border-subtle bg-white shadow-sm" style={{ width: canvasWidth, height: canvasHeight }}>
            <svg className="pointer-events-none absolute inset-0" width={canvasWidth} height={canvasHeight} aria-label="作业依赖连线">
              <defs>
                <marker id="startup-order-arrow" markerWidth="8" markerHeight="8" refX="6.5" refY="4" orient="auto" markerUnits="userSpaceOnUse">
                  <path d="M 0 0 L 8 4 L 0 8 Q 2 4 0 0" fill="#6d28d9" />
                </marker>
                <marker id="startup-order-arrow-cycle" markerWidth="8" markerHeight="8" refX="6.5" refY="4" orient="auto" markerUnits="userSpaceOnUse">
                  <path d="M 0 0 L 8 4 L 0 8 Q 2 4 0 0" fill="#e11d48" />
                </marker>
              </defs>
              {topology.dependencies.map((dependency, edgeIndex) => {
                const source = nodesById.get(dependency.source);
                const target = nodesById.get(dependency.target);
                if (!source || !target) return null;
                const from = point(source);
                const to = point(target);
                const startX = from.x + NODE_WIDTH + 4;
                const startY = from.y + NODE_HEIGHT / 2;
                const endX = to.x - 10;
                const endY = to.y + NODE_HEIGHT / 2;
                const bend = Math.min(110, Math.max(44, Math.abs(endX - startX) * 0.46));
                const path = target.level > source.level
                  ? `M ${startX} ${startY} C ${startX + bend} ${startY}, ${endX - bend} ${endY}, ${endX} ${endY}`
                  : (() => {
                    const sourceTop = { x: from.x + NODE_WIDTH / 2, y: from.y - 4 };
                    const targetTop = { x: to.x + NODE_WIDTH / 2, y: to.y - 10 };
                    const laneY = Math.min(sourceTop.y, targetTop.y) - 36 - (edgeIndex % 6) * 9;
                    return `M ${sourceTop.x} ${sourceTop.y} C ${sourceTop.x} ${sourceTop.y - 14}, ${sourceTop.x} ${laneY}, ${sourceTop.x} ${laneY} L ${targetTop.x} ${laneY} C ${targetTop.x} ${laneY}, ${targetTop.x} ${targetTop.y - 14}, ${targetTop.x} ${targetTop.y}`;
                  })();
                const blocked = source.blocked || target.blocked;
                return <g key={`${dependency.source}-${dependency.target}`}>
                  <path d={path} fill="none" stroke="white" strokeWidth="4" strokeLinecap="round" />
                  <path
                    d={path}
                    fill="none"
                    stroke={blocked ? '#e11d48' : '#7c3aed'}
                    strokeWidth={blocked ? 1.8 : 2}
                    strokeLinecap="round"
                    strokeDasharray={blocked ? '5 5' : undefined}
                    markerEnd={`url(#startup-order-arrow${blocked ? '-cycle' : ''})`}
                    vectorEffect="non-scaling-stroke"
                  >
                    <title>{`${source.name} → ${target.name}；依赖依据：${dependency.tables.join('、')}`}</title>
                  </path>
                </g>;
              })}
            </svg>

            {Array.from({ length: topology.levelCount }, (_, level) => {
              const isBlockedLayer = topology.nodes.some((node) => node.level === level && node.blocked);
              return <div key={`layer-${level}`} className={`absolute top-5 text-[11px] font-bold ${isBlockedLayer ? 'text-rose-700' : 'text-slate-400'}`} style={{ left: offsetX + LEFT + level * (NODE_WIDTH + COLUMN_GAP), top: offsetY + 20 }}>
                {isBlockedLayer ? '循环/阻塞' : `启动层级 ${level + 1}`}
              </div>;
            })}

            {topology.nodes.map((node) => {
              const position = point(node);
              return <button
                type="button"
                key={node.id}
                aria-pressed={selectedJobId === node.id}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={() => setSelectedJobId((current) => current === node.id ? null : node.id)}
                className={`absolute flex flex-col justify-between rounded-xl border p-4 text-left shadow-sm transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 ${node.blocked ? 'border-rose-300 bg-rose-50' : selectedJobId === node.id ? 'border-violet-500 bg-violet-50 ring-2 ring-violet-200' : 'border-violet-200 bg-white'}`}
                style={{ left: position.x, top: position.y, width: NODE_WIDTH, height: NODE_HEIGHT }}
                title={`${node.name}（作业 ID：${node.id}）`}
              >
                <div className="flex items-start gap-2">
                  <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-black ${node.blocked ? 'bg-rose-100 text-rose-700' : 'bg-violet-100 text-violet-800'}`}>
                    {node.blocked ? <AlertTriangle className="h-4 w-4" /> : node.level + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="line-clamp-2 break-all text-sm font-bold leading-5 text-slate-900">{node.name}</div>
                    <div className="mt-1 text-[10px] text-slate-500">作业 ID：{node.id}</div>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className={`text-[10px] font-semibold ${node.blocked ? 'text-rose-700' : 'text-violet-700'}`}>
                    {node.blocked ? '循环依赖或受循环阻塞' : `第 ${node.level + 1} 层启动`}
                  </div>
                  <JobRuntimeStatus status={node.status} />
                </div>
              </button>;
            })}
          </div>
        </div>
      )}
    </Modal>
  );
}

function JobRuntimeStatus({ status }: { status?: string }) {
  const meta: Record<string, { label: string; className: string }> = {
    CREATED: { label: '未启动', className: 'border-zinc-200 bg-zinc-50 text-zinc-600' },
    SUBMITTING: { label: '提交中', className: 'border-amber-200 bg-amber-50 text-amber-700' },
    RUNNING: { label: '运行中', className: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
    FINISHED: { label: '已完成', className: 'border-sky-200 bg-sky-50 text-sky-700' },
    FAILED: { label: '失败', className: 'border-rose-200 bg-rose-50 text-rose-700' },
    CANCELED: { label: '已停止', className: 'border-zinc-200 bg-zinc-50 text-zinc-600' },
    SUSPENDED: { label: '已挂起', className: 'border-orange-200 bg-orange-50 text-orange-700' },
  };
  const current = status ? meta[status.toUpperCase()] : undefined;
  return <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${current?.className ?? 'border-slate-200 bg-slate-50 text-slate-500'}`}>
    {current?.label ?? '状态未知'}
  </span>;
}
