'use client';

import { Modal, Tooltip } from '@/components/ui';
import { useListJobLineage, type JobLineageResponse } from '@/shared/api';
import { toast } from '@/lib/toast';
import { Activity, ArrowDown, ArrowRight, ArrowUp, Check, ChevronDown, Copy, ExternalLink, GitBranch, Layers3, Loader2, Maximize, Minus, Plus, RefreshCw, Search } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import { jobStatusLabel, runtimeModeLabel } from '@/shared/domain/job-labels';
import { LineageModeIcon, LineageRealtimeIndicator } from './lineage-job-indicators';
import { lineageJobSourceLabel } from './lineage-source-label';
import { clampLineageZoom, LINEAGE_FIT_ZOOM_MAX, LINEAGE_PAN_SPEED, LINEAGE_ZOOM_MAX, LINEAGE_ZOOM_MIN, LINEAGE_ZOOM_STEP, lineageWheelZoom, useLineageCanvasSpacePan } from './use-lineage-canvas-space-pan';

type Edge = JobLineageResponse & { sourceTable: string; targetTable: string };
type RuntimeModeFilter = 'ALL' | 'STREAMING' | 'BATCH' | 'UNKNOWN';

function jobHref(jobId?: number, displayId?: number) {
  const id = displayId ?? jobId;
  if (!id || id < 1) return null;
  return jobId != null && jobId < 0
    ? `/resource-center?tab=debezium&jobId=${id}`
    : `/development?view=develop&jobId=${id}`;
}

function JobInfoLink({ jobId, displayId, name }: { jobId?: number; displayId?: number; name: string }) {
  const href = jobHref(jobId, displayId);
  return href
    ? <span className="inline-flex items-center gap-1">{name}<a href={href} target="_blank" rel="noopener noreferrer" aria-label={`打开作业：${name}`} className="inline-flex text-indigo-600 hover:text-indigo-900"><ExternalLink className="h-3 w-3" /></a></span>
    : <span>{name}</span>;
}

type CanvasNode = {
  key: string;
  kind: 'table' | 'job';
  label: string;
  jobId?: number;
  displayId?: number;
  jobType?: string;
  runtimeModeSnapshot?: string;
  status?: string;
  sourceTypes?: string[];
  sourceTables?: string[];
  targetTables?: string[];
  level: number;
  row: number;
};

type CanvasLink = {
  key: string;
  source: string;
  target: string;
};

function jobTypeVisual(jobType?: string, jobId?: number) {
  const type = jobType?.toUpperCase();
  if (type === 'SQL') return { src: '/icons/flink-sql.svg', label: 'Flink SQL' };
  if (type === 'JAR') return { src: '/icons/flink-jar.svg', label: 'Flink JAR' };
  if (type === 'DEBEZIUM' || (jobId != null && jobId < 0)) return { src: '/icons/debezium.svg', label: 'Debezium' };
  return null;
}

function buildLineageCanvas(edges: Edge[], selectedTable: string) {
  const nodes = new Map<string, Omit<CanvasNode, 'level' | 'row'>>();
  const links = new Map<string, CanvasLink>();
  const addLink = (source: string, target: string) => {
    const key = `${source}->${target}`;
    if (!links.has(key)) links.set(key, { key, source, target });
  };
  edges.forEach((edge) => {
    const sourceKey = `table:${edge.sourceTable}`;
    const targetKey = `table:${edge.targetTable}`;
    const jobKey = `job:${edge.jobId ?? edge.jobName ?? 'unknown'}`;
    nodes.set(sourceKey, { key: sourceKey, kind: 'table', label: edge.sourceTable });
    nodes.set(targetKey, { key: targetKey, kind: 'table', label: edge.targetTable });
    const jobName = edge.jobName || `作业 #${edge.jobId}`;
    const currentJob = nodes.get(jobKey);
    nodes.set(jobKey, {
      key: jobKey,
      kind: 'job',
      label: jobName,
      jobId: edge.jobId,
      displayId: edge.jobDisplayId ?? edge.jobId,
      jobType: edge.jobType,
      runtimeModeSnapshot: edge.runtimeModeSnapshot,
      status: edge.status,
      sourceTypes: [...new Set([...(currentJob?.sourceTypes ?? []), ...(edge.sourceType ? [edge.sourceType] : [])])].sort(),
      sourceTables: [...new Set([...(currentJob?.sourceTables ?? []), edge.sourceTable])].sort(),
      targetTables: [...new Set([...(currentJob?.targetTables ?? []), edge.targetTable])].sort(),
    });
    addLink(sourceKey, jobKey);
    addLink(jobKey, targetKey);
  });

  const outgoing = new Map([...nodes.keys()].map((key) => [key, [] as string[]]));
  const incoming = new Map([...nodes.keys()].map((key) => [key, 0]));
  links.forEach(({ source, target }) => {
    outgoing.get(source)?.push(target);
    incoming.set(target, (incoming.get(target) ?? 0) + 1);
  });
  const levels = new Map([...nodes.keys()].map((key) => [key, 0]));
  const queue = [...nodes.keys()].filter((key) => incoming.get(key) === 0);
  const visited = new Set<string>();
  while (queue.length) {
    const key = queue.shift()!;
    visited.add(key);
    outgoing.get(key)?.forEach((target) => {
      levels.set(target, Math.max(levels.get(target) ?? 0, (levels.get(key) ?? 0) + 1));
      incoming.set(target, (incoming.get(target) ?? 0) - 1);
      if (incoming.get(target) === 0) queue.push(target);
    });
  }
  const lastLevel = Math.max(0, ...levels.values());
  nodes.forEach((_, key) => {
    if (!visited.has(key)) levels.set(key, lastLevel + 1);
  });

  const layers = new Map<number, string[]>();
  levels.forEach((level, key) => {
    const layer = layers.get(level) ?? [];
    layer.push(key);
    layers.set(level, layer);
  });
  layers.forEach((keys) => keys.sort((a, b) => {
    const aSelected = nodes.get(a)?.kind === 'table' && nodes.get(a)?.label === selectedTable;
    const bSelected = nodes.get(b)?.kind === 'table' && nodes.get(b)?.label === selectedTable;
    if (aSelected !== bSelected) return aSelected ? -1 : 1;
    return nodes.get(a)!.label.localeCompare(nodes.get(b)!.label);
  }));
  const predecessors = new Map([...nodes.keys()].map((key) => [key, [] as string[]]));
  links.forEach(({ source, target }) => predecessors.get(target)?.push(source));
  const ranks = new Map<string, number>();
  const updateRanks = (level: number) => layers.get(level)?.forEach((key, index) => ranks.set(key, index));
  layers.forEach((_, level) => updateRanks(level));
  const sortByNeighbors = (level: number, neighbors: Map<string, string[]>) => {
    const keys = layers.get(level);
    if (!keys) return;
    const priorRanks = new Map(keys.map((key, index) => [key, index]));
    keys.sort((a, b) => {
      const aSelected = nodes.get(a)?.kind === 'table' && nodes.get(a)?.label === selectedTable;
      const bSelected = nodes.get(b)?.kind === 'table' && nodes.get(b)?.label === selectedTable;
      if (aSelected !== bSelected) return aSelected ? -1 : 1;
      const averageRank = (key: string) => {
        const values = (neighbors.get(key) ?? []).map((neighbor) => ranks.get(neighbor)).filter((rank): rank is number => rank != null);
        return values.length ? values.reduce((sum, rank) => sum + rank, 0) / values.length : null;
      };
      const aRank = averageRank(a);
      const bRank = averageRank(b);
      if (aRank != null && bRank != null && aRank !== bRank) return aRank - bRank;
      if (aRank != null && bRank == null) return -1;
      if (aRank == null && bRank != null) return 1;
      return priorRanks.get(a)! - priorRanks.get(b)!;
    });
    updateRanks(level);
  };
  const maxLevel = Math.max(0, ...layers.keys());
  for (let pass = 0; pass < 4; pass += 1) {
    for (let level = 1; level <= maxLevel; level += 1) sortByNeighbors(level, predecessors);
    for (let level = maxLevel - 1; level >= 0; level -= 1) sortByNeighbors(level, outgoing);
  }
  const positioned: CanvasNode[] = [];
  layers.forEach((keys, level) => {
    keys.forEach((key, row) => positioned.push({ ...nodes.get(key)!, level, row }));
  });
  return { nodes: positioned, links: [...links.values()] };
}

function LineageCanvas({ edges, selectedTable, pathFilterTables, onSelectTable, onTogglePathFilter }: {
  edges: Edge[];
  selectedTable: string;
  pathFilterTables: string[];
  onSelectTable: (table: string) => void;
  onTogglePathFilter: (table: string) => void;
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasStageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ x: number; y: number; scrollLeft: number; scrollTop: number; pointerId: number; moved: boolean } | null>(null);
  const suppressClickRef = useRef(false);
  const [dragging, setDragging] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [copiedTable, setCopiedTable] = useState<string | null>(null);
  const [hoveredLinkKey, setHoveredLinkKey] = useState<string | null>(null);
  const graph = useMemo(() => buildLineageCanvas(edges, selectedTable), [edges, selectedTable]);
  const spacePanActive = useLineageCanvasSpacePan();
  const nodeWidth = 240;
  const columnGap = 112;
  const nodeHeight = 156;
  const rowGap = 44;
  const left = 160;
  const byKey = new Map(graph.nodes.map((node) => [node.key, node]));
  const longRouteIndexes = new Map<string, number>();
  graph.links.forEach((link) => {
    const source = byKey.get(link.source);
    const target = byKey.get(link.target);
    if (!source || !target) return;
    if (target.level <= source.level || target.level > source.level + 1) {
      longRouteIndexes.set(link.key, longRouteIndexes.size);
    }
  });
  const renderedLinks = graph.links
    .map((link) => ({ link }))
    .sort((a, b) => Number(a.link.key === hoveredLinkKey) - Number(b.link.key === hoveredLinkKey));
  const top = 120 + longRouteIndexes.size * 10;
  const position = (node: CanvasNode) => ({
    x: left + node.level * (nodeWidth + columnGap),
    y: top + node.row * (nodeHeight + rowGap),
  });
  const maxLevel = Math.max(0, ...graph.nodes.map((node) => node.level));
  const maxRow = Math.max(0, ...graph.nodes.map((node) => node.row));
  const width = Math.max(800, left * 2 + (maxLevel + 1) * nodeWidth + maxLevel * columnGap);
  const height = Math.max(560, top + 120 + (maxRow + 1) * nodeHeight + maxRow * rowGap);

  const zoomAround = (nextZoom: number, clientX?: number, clientY?: number) => {
    const viewport = viewportRef.current;
    const stage = canvasStageRef.current;
    if (!viewport || !stage) return;
    const boundedZoom = clampLineageZoom(nextZoom);
    if (boundedZoom === zoom) return;
    const rect = viewport.getBoundingClientRect();
    const stageRect = stage.getBoundingClientRect();
    const anchorX = clientX ?? rect.left + rect.width / 2;
    const anchorY = clientY ?? rect.top + rect.height / 2;
    const graphX = (anchorX - stageRect.left) / zoom;
    const graphY = (anchorY - stageRect.top) / zoom;
    setZoom(boundedZoom);
    window.requestAnimationFrame(() => {
      const updatedStageRect = stage.getBoundingClientRect();
      viewport.scrollLeft += updatedStageRect.left + graphX * boundedZoom - anchorX;
      viewport.scrollTop += updatedStageRect.top + graphY * boundedZoom - anchorY;
    });
  };

  const fitCanvas = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const availableWidth = Math.max(1, viewport.clientWidth - 48);
    const availableHeight = Math.max(1, viewport.clientHeight - 48);
    const nextZoom = Math.max(LINEAGE_ZOOM_MIN, Math.min(LINEAGE_FIT_ZOOM_MAX, availableWidth / width, availableHeight / height));
    setZoom(nextZoom);
    window.requestAnimationFrame(() => {
      const stage = canvasStageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      const viewportRect = viewport.getBoundingClientRect();
      viewport.scrollLeft += rect.left + rect.width / 2 - (viewportRect.left + viewportRect.width / 2);
      viewport.scrollTop += rect.top + rect.height / 2 - (viewportRect.top + viewportRect.height / 2);
    });
  }, [height, width]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(fitCanvas);
    return () => window.cancelAnimationFrame(frame);
  }, [fitCanvas, selectedTable]);

  return <div className="relative h-full min-h-0 flex-1 overflow-hidden bg-white">
    <div
    ref={viewportRef}
    data-lineage-canvas
    className={`absolute inset-0 overflow-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${dragging ? 'cursor-grabbing' : spacePanActive ? 'cursor-grab' : 'cursor-default'}`}
    style={{ touchAction: 'none' }}
    onPointerDownCapture={(event) => {
      const shouldPan = (event.button === 0 && spacePanActive) || event.button === 1;
      if (!shouldPan || (event.target instanceof Element && event.target.closest('[data-canvas-controls]'))) return;
      const viewport = viewportRef.current;
      if (!viewport) return;
      event.preventDefault();
      dragRef.current = {
        x: event.clientX,
        y: event.clientY,
        scrollLeft: viewport.scrollLeft,
        scrollTop: viewport.scrollTop,
        pointerId: event.pointerId,
        moved: false,
      };
      viewport.setPointerCapture(event.pointerId);
    }}
    onPointerMove={(event) => {
      const drag = dragRef.current;
      const viewport = viewportRef.current;
      if (!drag || !viewport || drag.pointerId !== event.pointerId) return;
      const deltaX = event.clientX - drag.x;
      const deltaY = event.clientY - drag.y;
      if (!drag.moved && Math.hypot(deltaX, deltaY) < 5) return;
      if (!drag.moved) {
        drag.moved = true;
        setDragging(true);
      }
      viewport.scrollLeft = drag.scrollLeft - deltaX * LINEAGE_PAN_SPEED;
      viewport.scrollTop = drag.scrollTop - deltaY * LINEAGE_PAN_SPEED;
      event.preventDefault();
    }}
    onPointerUp={(event) => {
      const didMove = dragRef.current?.moved ?? false;
      dragRef.current = null;
      setDragging(false);
      if (didMove) {
        suppressClickRef.current = true;
        window.setTimeout(() => { suppressClickRef.current = false; }, 0);
      }
      if (viewportRef.current?.hasPointerCapture(event.pointerId)) viewportRef.current.releasePointerCapture(event.pointerId);
    }}
    onPointerCancel={() => { dragRef.current = null; setDragging(false); }}
    onClickCapture={(event) => {
      if (!suppressClickRef.current) return;
      suppressClickRef.current = false;
      event.preventDefault();
      event.stopPropagation();
    }}
    onWheel={(event) => {
      if (!event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      zoomAround(lineageWheelZoom(zoom, event.deltaY), event.clientX, event.clientY);
    }}
  >
    <div className="grid min-h-full min-w-full place-items-center" style={{ width: width * zoom, height: height * zoom }}>
      <div className="relative" style={{ width: width * zoom, height: height * zoom }}>
      <div ref={canvasStageRef} className="absolute left-0 top-0 origin-top-left" style={{ width, height, transform: `scale(${zoom})` }}>
      <svg className="pointer-events-none absolute inset-0" width={width} height={height} aria-hidden="true">
        <defs><marker id="lineage-canvas-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto" markerUnits="strokeWidth"><path d="M1,1 L7,4 L1,7" fill="none" stroke="#928bd0" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></marker></defs>
        {renderedLinks.map(({ link }) => {
          const from = byKey.get(link.source);
          const to = byKey.get(link.target);
          if (!from || !to) return null;
          const fromPosition = position(from);
          const toPosition = position(to);
          const startX = fromPosition.x + nodeWidth;
          const startY = fromPosition.y + nodeHeight / 2;
          const endX = toPosition.x;
          const endY = toPosition.y + nodeHeight / 2;
          const bend = Math.max(40, (endX - startX) * 0.46);
          const curveDirection = endY >= startY ? 1 : -1;
          const curveDip = Math.min(18, Math.max(10, Math.abs(endY - startY) * 0.12));
          const longRouteIndex = longRouteIndexes.get(link.key);
          const path = longRouteIndex == null
            ? `M ${startX} ${startY} C ${startX + bend} ${startY + curveDip * curveDirection}, ${endX - bend} ${endY + curveDip * curveDirection}, ${endX} ${endY}`
            : (() => {
              const laneY = top - 20 - longRouteIndex * 10;
              return `M ${startX} ${startY} C ${startX + 24} ${startY}, ${startX + 24} ${laneY}, ${startX + 48} ${laneY} L ${endX - 48} ${laneY} C ${endX - 24} ${laneY}, ${endX - 24} ${endY}, ${endX} ${endY}`;
            })();
          const hovered = link.key === hoveredLinkKey;
          return <g key={link.key}>
            <path d={path} fill="none" stroke={hovered ? '#5b21b6' : '#928bd0'} strokeWidth={hovered ? 3 : 1.35} strokeOpacity={hovered ? 1 : 0.82} strokeLinecap="round" markerEnd="url(#lineage-canvas-arrow)" pointerEvents="stroke" className="cursor-pointer" onPointerEnter={() => setHoveredLinkKey(link.key)} onPointerLeave={() => setHoveredLinkKey((current) => current === link.key ? null : current)} aria-label={`血缘连线：${from.label} → ${to.label}`}><title>{`${from.label} → ${to.label}`}</title></path>
          </g>;
        })}
      </svg>
      {graph.nodes.map((node) => {
        const { x, y } = position(node);
        const pathSelected = node.kind === 'table' && pathFilterTables.includes(node.label);
        const currentSelected = node.kind === 'table' && !pathFilterTables.length && node.label === selectedTable;
        if (node.kind === 'job') {
          const href = jobHref(node.jobId, node.displayId);
          const typeVisual = jobTypeVisual(node.jobType, node.jobId);
          const sourceLabel = lineageJobSourceLabel(node.sourceTypes ?? [], node.jobId ?? 0);
          const sourceTables = node.sourceTables ?? [];
          const targetTables = node.targetTables ?? [];
          return <div key={node.key} className="absolute rounded-2xl border border-indigo-200 bg-white shadow-md shadow-indigo-100/70 transition hover:-translate-y-0.5 hover:shadow-lg" style={{ left: x, top: y, width: nodeWidth, height: nodeHeight }}>
            <div role="group" aria-label={`作业节点：${node.label}，作业 ID：${node.displayId ?? node.jobId ?? '未知'}，${runtimeModeLabel(node.runtimeModeSnapshot, 'long')}，${jobStatusLabel(node.status)}`} className="flex h-full flex-col justify-between rounded-xl px-3 py-2.5 text-left">
              <div className="min-w-0 pr-7">
                <div className="flex min-w-0 items-start gap-1.5">
                  {typeVisual ? <Tooltip asChild content={typeVisual.label} side="top"><Image src={typeVisual.src} alt={typeVisual.label} width={15} height={15} className="mt-0.5 h-[15px] w-[15px] shrink-0" /></Tooltip> : <Layers3 className="mt-0.5 h-4 w-4 shrink-0 text-indigo-500" />}
                  <span className="line-clamp-2 break-all text-[11px] font-bold leading-4 text-indigo-950">{node.label}</span>
                </div>
                <div className="mt-1 flex min-w-0 items-center gap-1 text-[9px] leading-3 text-slate-500"><span className="shrink-0">ID：{node.displayId ?? node.jobId ?? '未知'}</span><LineageModeIcon mode={node.runtimeModeSnapshot} className="h-3 w-3" /><Tooltip asChild content={`来源：${sourceLabel}`}><span className="min-w-0 truncate">· 来源 {sourceLabel}</span></Tooltip></div>
              </div>
              <div className="space-y-1 border-t border-slate-100 pt-1.5">
                <Tooltip asChild side="top" content={<div className="max-w-[70vw] break-all text-[10px] leading-4">{sourceTables.length ? sourceTables.join('\n') : '无读表记录'}</div>}>
                  <div tabIndex={0} role="note" aria-label={`读表，共 ${sourceTables.length} 张`} className="flex min-w-0 cursor-help items-center gap-1.5 text-[9px] leading-3">
                    <span className="shrink-0 rounded bg-slate-100 px-1 py-0.5 font-bold text-slate-500">读表</span>
                    <span className="min-w-0 truncate text-slate-600">{sourceTables[0] ?? '—'}{sourceTables.length > 1 ? ` +${sourceTables.length - 1}` : ''}</span>
                  </div>
                </Tooltip>
                <Tooltip asChild side="top" content={<div className="max-w-[70vw] break-all text-[10px] leading-4">{targetTables.length ? targetTables.join('\n') : '无写表记录'}</div>}>
                  <div tabIndex={0} role="note" aria-label={`写表，共 ${targetTables.length} 张`} className="flex min-w-0 cursor-help items-center gap-1.5 text-[9px] leading-3">
                    <span className="shrink-0 rounded bg-violet-50 px-1 py-0.5 font-bold text-violet-700">写表</span>
                    <span className="min-w-0 truncate text-violet-800">{targetTables[0] ?? '—'}{targetTables.length > 1 ? ` +${targetTables.length - 1}` : ''}</span>
                  </div>
                </Tooltip>
              </div>
              <div className="flex min-w-0 items-center justify-end gap-1.5 text-[9px] font-semibold text-slate-600">
                <LineageRealtimeIndicator refreshSeconds={30} />
                <span className="truncate">{jobStatusLabel(node.status)}</span>
              </div>
            </div>
            {href ? <Tooltip asChild content="打开作业" side="top"><a href={href} target="_blank" rel="noopener noreferrer" onPointerDown={(event) => event.stopPropagation()} aria-label={`打开作业：${node.label}`} className="absolute right-2 top-2 inline-flex h-6 w-6 items-center justify-center rounded-md bg-white/95 text-indigo-600 shadow-sm transition-colors hover:bg-indigo-100 hover:text-indigo-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"><ExternalLink className="h-3.5 w-3.5" /></a></Tooltip> : null}
          </div>;
        }
        return <div key={node.key} className={`absolute rounded-2xl border shadow-md shadow-slate-200/60 transition hover:-translate-y-0.5 hover:shadow-lg ${pathSelected ? 'border-amber-400 bg-amber-50 ring-2 ring-amber-200' : currentSelected ? 'border-violet-400 bg-violet-50 ring-2 ring-violet-200' : 'border-slate-200 bg-white'}`} style={{ left: x, top: y, width: nodeWidth, height: nodeHeight }}>
          <button type="button" onClick={(event) => {
            if (event.shiftKey || event.ctrlKey || event.metaKey) onTogglePathFilter(node.label);
            else onSelectTable(node.label);
          }} aria-label={`${pathSelected ? '取消筛选' : '查看'} ${node.label} 的血缘；按住 Shift、Ctrl 或 Command 多选筛选`} aria-pressed={pathSelected} className="flex h-full w-full cursor-grab flex-col justify-center rounded-xl px-3 py-2.5 pr-10 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400">
          <span className="mb-2 inline-flex w-fit items-center gap-1 rounded-full bg-violet-50 px-2 py-1 text-[9px] font-bold uppercase tracking-wide text-violet-600"><Layers3 className="h-3 w-3" />表</span>
          <span className="break-all font-mono text-[11px] font-semibold leading-4 text-slate-800">{node.label}</span>
          </button>
          <button type="button" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => {
            event.stopPropagation();
            void navigator.clipboard.writeText(node.label).then(() => {
              setCopiedTable(node.key);
              window.setTimeout(() => setCopiedTable((current) => current === node.key ? null : current), 1200);
            }).catch(() => toast.error('复制失败，请检查浏览器剪贴板权限'));
          }} aria-label={`复制表名：${node.label}`} className="absolute right-2 top-2 inline-flex h-6 w-6 items-center justify-center rounded-md bg-white/90 text-slate-500 shadow-sm hover:bg-violet-100 hover:text-violet-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400">
            {copiedTable === node.key ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
          </button>
        </div>;
      })}
      </div>
      </div>
    </div>
    </div>
    <div data-canvas-controls className="absolute bottom-3 right-3 z-10 inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-white/95 p-1 shadow-md">
      <span className="px-2 text-[10px] text-slate-400">空格拖动 · Ctrl/⌘滚轮</span>
      <button type="button" onClick={() => zoomAround(zoom - LINEAGE_ZOOM_STEP)} disabled={zoom <= LINEAGE_ZOOM_MIN} aria-label="缩小画布" className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"><Minus className="h-4 w-4" /></button>
      <span className="min-w-12 text-center text-xs font-semibold tabular-nums text-slate-600">{Math.round(zoom * 100)}%</span>
      <button type="button" onClick={() => zoomAround(zoom + LINEAGE_ZOOM_STEP)} disabled={zoom >= LINEAGE_ZOOM_MAX} aria-label="放大画布" className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"><Plus className="h-4 w-4" /></button>
      <button type="button" onClick={fitCanvas} aria-label="适应完整血缘画布" className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-600 hover:bg-violet-100 hover:text-violet-800"><Maximize className="h-3.5 w-3.5" /></button>
    </div>
  </div>;
}

function collectPathEdges(selectedTables: string[], edges: Edge[]) {
  if (!selectedTables.length) return [];
  const catalogsByDatabaseTable = new Map<string, Set<string>>();
  edges.flatMap((edge) => [edge.sourceTable, edge.targetTable]).forEach((table) => {
    const parts = table.split('.');
    if (parts.length !== 3 || table.includes('://')) return;
    const key = `${parts[1]}.${parts[2]}`.toLocaleLowerCase();
    const catalogs = catalogsByDatabaseTable.get(key) ?? new Set<string>();
    catalogs.add(parts[0].toLocaleLowerCase());
    catalogsByDatabaseTable.set(key, catalogs);
  });
  const tableKey = (table: string) => {
    const parts = table.split('.');
    if (parts.length === 3 && !table.includes('://')) {
      const databaseTable = `${parts[1]}.${parts[2]}`.toLocaleLowerCase();
      if ((catalogsByDatabaseTable.get(databaseTable)?.size ?? 0) > 1) return databaseTable;
    }
    return table.toLocaleLowerCase();
  };
  const upstreamEdges = new Map<string, number[]>();
  const downstreamEdges = new Map<string, number[]>();
  edges.forEach((edge, index) => {
    const sourceKey = tableKey(edge.sourceTable);
    const targetKey = tableKey(edge.targetTable);
    const incoming = upstreamEdges.get(targetKey) ?? [];
    const outgoing = downstreamEdges.get(sourceKey) ?? [];
    incoming.push(index);
    outgoing.push(index);
    upstreamEdges.set(targetKey, incoming);
    downstreamEdges.set(sourceKey, outgoing);
  });
  const collectForTable = (selectedTable: string) => {
    const included = new Set<number>();
    const walk = (startTable: string, upstream: boolean) => {
      const visitedTables = new Set([tableKey(startTable)]);
      const queue = [startTable];
      for (let cursor = 0; cursor < queue.length; cursor += 1) {
        const table = queue[cursor];
        const key = tableKey(table);
        const edgeIndexes = (upstream ? upstreamEdges : downstreamEdges).get(key) ?? [];
        edgeIndexes.forEach((index) => {
          included.add(index);
          const edge = edges[index];
          const nextTable = upstream ? edge.sourceTable : edge.targetTable;
          const nextKey = tableKey(nextTable);
          if (visitedTables.has(nextKey)) return;
          visitedTables.add(nextKey);
          queue.push(nextTable);
        });
      }
    };
    walk(selectedTable, true);
    walk(selectedTable, false);
    return included;
  };
  const paths = selectedTables.map(collectForTable);
  const included = paths.slice(1).reduce(
    (intersection, path) => new Set([...intersection].filter((index) => path.has(index))),
    paths[0],
  );
  return edges.filter((_, index) => included.has(index));
}

export function SqlLineagePluginPanel({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const query = useListJobLineage({ query: { enabled: open, refetchInterval: open ? 30_000 : false, staleTime: 0 } });
  const [selectedTable, setSelectedTable] = useState('');
  const [pathFilterTables, setPathFilterTables] = useState<string[]>([]);
  const [searchText, setSearchText] = useState('');
  const [runtimeModeFilter, setRuntimeModeFilter] = useState<RuntimeModeFilter>('ALL');
  const edges = useMemo(() => {
    const validEdges = (query.data ?? []).filter(
      (edge): edge is Edge => Boolean(edge.sourceTable && edge.targetTable),
    );
    const physicalPaimonNames = new Map<string, string>();
    validEdges.forEach((edge) => {
      if (edge.sourceType?.toLocaleLowerCase() !== 'kafka' || !edge.targetTable.toLocaleLowerCase().startsWith('paimon.')) return;
      physicalPaimonNames.set(edge.targetTable.toLocaleLowerCase(), edge.targetTable);
    });
    return validEdges.map((edge) => ({
      ...edge,
      sourceTable: physicalPaimonNames.get(edge.sourceTable.toLocaleLowerCase()) ?? edge.sourceTable,
      targetTable: physicalPaimonNames.get(edge.targetTable.toLocaleLowerCase()) ?? edge.targetTable,
    }));
  }, [query.data]);
  const filteredEdges = useMemo(() => edges.filter((edge) => {
    if (runtimeModeFilter === 'ALL') return true;
    if (runtimeModeFilter === 'UNKNOWN') return edge.runtimeModeSnapshot !== 'STREAMING' && edge.runtimeModeSnapshot !== 'BATCH';
    return edge.runtimeModeSnapshot === runtimeModeFilter;
  }), [edges, runtimeModeFilter]);
  const tables = useMemo(() => [...new Set(filteredEdges.flatMap((edge) => [edge.sourceTable, edge.targetTable]))].sort(), [filteredEdges]);
  const jobsByTable = useMemo(() => {
    const names = new Map<string, Set<string>>();
    filteredEdges.forEach((edge) => {
      const name = edge.jobName || `作业 #${edge.jobId}`;
      [edge.sourceTable, edge.targetTable].forEach((table) => {
        const tableJobs = names.get(table) ?? new Set<string>();
        tableJobs.add(name);
        names.set(table, tableJobs);
      });
    });
    return new Map([...names].map(([table, values]) => [table, [...values].sort()]));
  }, [filteredEdges]);
  const visibleTables = useMemo(() => {
    const keyword = searchText.trim().toLocaleLowerCase();
    return keyword ? tables.filter((table) => table.toLocaleLowerCase().includes(keyword)) : tables;
  }, [searchText, tables]);
  const activeTable = tables.includes(selectedTable) ? selectedTable : tables[0] ?? '';
  const activePathFilterTables = pathFilterTables.filter((table) => tables.includes(table));

  const selectTable = (table: string) => {
    setSelectedTable(table);
    setPathFilterTables([]);
  };
  const togglePathFilterTable = (table: string) => {
    if (pathFilterTables.includes(table)) {
      const next = pathFilterTables.filter((selected) => selected !== table);
      setPathFilterTables(next);
      if (activeTable === table && next.length) setSelectedTable(next[next.length - 1]);
      return;
    }
    setSelectedTable(table);
    setPathFilterTables([...pathFilterTables, table]);
  };

  const upstream = filteredEdges.filter((edge) => edge.targetTable === activeTable);
  const downstream = filteredEdges.filter((edge) => edge.sourceTable === activeTable);
  const pathEdges = activeTable ? collectPathEdges(activePathFilterTables.length ? activePathFilterTables : [activeTable], filteredEdges) : [];

  return <Modal
    open={open}
    onOpenChange={onOpenChange}
    title="表血缘"
    titleExtra={<span className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[10px] font-semibold text-sky-700"><GitBranch className="h-3.5 w-3.5" />表关系图谱</span>}
    description="展示基于各作业当前已保存草稿 SQL 生成的上下游关系；草稿与已发布版本可能不同，实际运行请以发布版本为准。"
    size="fullscreen"
    showFooter={false}
    headerClassName="border-b-slate-200 bg-gradient-to-r from-sky-50/70 via-white to-white px-5 py-3.5 sm:px-7"
    bodyClassName="flex min-h-0 flex-1 flex-col overflow-hidden p-0"
    className="h-[96vh] max-h-[96vh] max-w-[99vw] rounded-2xl"
  >
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <aside className="flex min-h-0 shrink-0 flex-col border-b border-slate-200 bg-slate-50/80 lg:w-[260px] lg:border-b-0 lg:border-r">
          <div className="border-b border-border-subtle p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-800"><span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-100 text-sky-700"><GitBranch className="h-3.5 w-3.5" /></span>表目录</div>
              <span className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold tabular-nums text-slate-600">{tables.length} 张表</span>
            </div>
            <label className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="搜索表名" className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-violet-300 focus:ring-2 focus:ring-violet-100" />
            </label>
            <div className="mt-3 flex flex-wrap gap-1.5" aria-label="按作业模式筛选">
              {([['ALL', '全部'], ['STREAMING', '流'], ['BATCH', '批'], ['UNKNOWN', '未知']] as const).map(([value, label]) => (
                <Tooltip asChild key={value} content={value === 'STREAMING' ? '流处理' : value === 'BATCH' ? '批处理' : undefined}><button type="button" onClick={() => setRuntimeModeFilter(value)} aria-label={value === 'STREAMING' ? '按流处理筛选' : value === 'BATCH' ? '按批处理筛选' : value === 'UNKNOWN' ? '按模式未知筛选' : '显示全部模式'} aria-pressed={runtimeModeFilter === value} className={`inline-flex items-center justify-center rounded-full border px-2.5 py-1 text-[10px] font-semibold transition ${runtimeModeFilter === value ? 'border-violet-300 bg-violet-50 text-violet-800' : 'border-border-subtle bg-white text-slate-500 hover:bg-slate-50'}`}>{value === 'STREAMING' ? <Activity className="h-3 w-3" aria-hidden="true" /> : value === 'BATCH' ? <Layers3 className="h-3 w-3" aria-hidden="true" /> : label}</button></Tooltip>
              ))}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-auto p-2">
            {visibleTables.map((table) => {
              const inputCount = edges.filter((edge) => edge.targetTable === table).length;
              const outputCount = edges.filter((edge) => edge.sourceTable === table).length;
              const tableJobs = jobsByTable.get(table) ?? [];
              const active = table === activeTable;
              return <button key={table} type="button" onClick={() => selectTable(table)} aria-pressed={active} className={`mb-1.5 w-full rounded-xl border px-3 py-3 text-left transition ${active ? 'border-violet-200 bg-white shadow-sm ring-1 ring-violet-100' : 'border-transparent hover:border-slate-200 hover:bg-white hover:shadow-sm'}`}>
                <div className={`break-all font-mono text-[11px] leading-5 ${active ? 'font-bold text-violet-900' : 'font-medium text-slate-700'}`}>{table}</div>
                <div className="mt-2 flex gap-2 text-[10px] font-semibold"><span className="rounded-md bg-sky-50 px-2 py-1 text-sky-700">上游 {inputCount}</span><span className="rounded-md bg-emerald-50 px-2 py-1 text-emerald-700">下游 {outputCount}</span></div>
                <Tooltip content={<div className="max-w-72 whitespace-pre-line break-all text-xs leading-5">{tableJobs.length ? tableJobs.join('\n') : '未知'}</div>}>
                  <div className="mt-1 truncate text-[10px] leading-4 text-slate-500">作业：{tableJobs.slice(0, 2).join('、') || '未知'}{tableJobs.length > 2 ? ` +${tableJobs.length - 2}` : ''}</div>
                </Tooltip>
              </button>;
            })}
            {!visibleTables.length ? <p className="px-3 py-8 text-center text-xs text-slate-400">没有匹配的表</p> : null}
          </div>
        </aside>

        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-white">
          {query.isLoading ? <div className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />正在读取已保存的血缘关系…</div>
            : query.error ? <div className="m-6 rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700">读取表血缘失败，请稍后重试。</div>
            : !tables.length && edges.length && runtimeModeFilter !== 'ALL' ? <div className="m-6 flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-slate-50 text-center">
            <GitBranch className="h-9 w-9 text-slate-300" />
            <p className="mt-3 text-sm font-semibold text-slate-600">没有符合该作业模式的血缘</p>
            <button type="button" onClick={() => setRuntimeModeFilter('ALL')} className="mt-3 rounded-lg border border-violet-200 bg-white px-3 py-1.5 text-xs font-semibold text-violet-700 hover:bg-violet-50">查看全部模式</button>
          </div> : !tables.length ? <div className="m-6 flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-slate-50 text-center">
            <GitBranch className="h-9 w-9 text-slate-300" />
            <p className="mt-3 text-sm font-semibold text-slate-600">还没有可展示的表关系</p>
            <p className="mt-1 max-w-lg text-xs leading-5 text-slate-400">请在 Flink 作业配置中勾选“生成血缘关系”，再点击插件卡片的“生成”。已启用且配置了明确表清单的 Debezium 作业会自动显示源表到 Kafka Topic 的关系。</p>
          </div> : <>
          <div className="shrink-0 border-b border-slate-200 bg-white px-3 py-1.5 sm:px-5">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <div className="flex min-w-0 items-center gap-2">
                <span className="shrink-0 text-[10px] font-semibold text-slate-400">当前表</span>
                <Tooltip asChild content={activeTable}><h3 className="truncate font-mono text-xs font-bold leading-5 text-slate-900 sm:text-[13px]">{activeTable}</h3></Tooltip>
                {query.isFetching ? <Loader2 className="h-3 w-3 shrink-0 animate-spin text-slate-400" aria-label="正在刷新" /> : null}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
                <Tooltip asChild content="刷新"><span className="inline-flex"><button type="button" onClick={() => void query.refetch()} disabled={query.isFetching} aria-label="刷新血缘" className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-border-subtle text-slate-500 hover:bg-slate-50 disabled:opacity-50"><RefreshCw className={`h-3 w-3 ${query.isFetching ? 'animate-spin' : ''}`} /></button></span></Tooltip>
                <span className="inline-flex h-6 items-center gap-1 rounded-md bg-sky-50 px-2 text-sky-700"><ArrowUp className="h-3 w-3" />{upstream.length}</span>
                <span className="inline-flex h-6 items-center gap-1 rounded-md bg-emerald-50 px-2 text-emerald-700"><ArrowDown className="h-3 w-3" />{downstream.length}</span>
                <Tooltip asChild content="关联路径数量"><span className="inline-flex h-6 items-center rounded-md bg-violet-50 px-2 text-violet-700">路径 {pathEdges.length}</span></Tooltip>
              </div>
            </div>
          </div>

          <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-2 sm:p-3">
            <div className="flex min-h-0 flex-1 flex-col gap-2">
              <details open className="group order-1 shrink-0 rounded-lg border border-slate-200 bg-white">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-2 text-xs [&::-webkit-details-marker]:hidden">
                  <span className="font-semibold text-slate-700">直接流向</span>
                  <span className="flex min-w-0 items-center gap-2 text-[10px] text-slate-500"><span>上游 <strong className="text-sky-700">{upstream.length}</strong></span><span>下游 <strong className="text-emerald-700">{downstream.length}</strong></span><ChevronDown className="h-3.5 w-3.5 shrink-0 transition-transform group-open:rotate-180" /></span>
                </summary>
                <div className="grid items-stretch gap-1.5 border-t border-slate-100 p-2 md:grid-cols-[minmax(0,1fr)_24px_minmax(0,1.1fr)_24px_minmax(0,1fr)]">
                  <div className="min-w-0 rounded-lg border border-sky-200 bg-white p-2">
                    <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold text-sky-800"><ArrowUp className="h-3.5 w-3.5" />上游输入表</div>
                    {upstream.length ? <ul className="space-y-1">{upstream.slice(0, 3).map((edge, index) => <li key={`up-${edge.jobId}-${edge.statementIndex}-${edge.sourceTable}-${index}`} className="rounded-md bg-sky-50 px-2 py-1.5">
                      <button type="button" onClick={() => selectTable(edge.sourceTable)} aria-label={`查看 ${edge.sourceTable} 的血缘`} className="break-all text-left font-mono text-[11px] font-semibold leading-4 text-sky-950 hover:text-sky-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400">{edge.sourceTable}</button>
                      <div className="mt-1 flex flex-wrap items-center gap-1 break-words text-[10px] text-slate-500">作业：<JobInfoLink jobId={edge.jobId} displayId={edge.jobDisplayId} name={edge.jobName || `#${edge.jobId}`} /><LineageModeIcon mode={edge.runtimeModeSnapshot} focusable /><span>· {jobStatusLabel(edge.status)}</span><LineageRealtimeIndicator refreshSeconds={30} focusable /></div>
                    </li>)}</ul> : <p className="rounded-lg border border-dashed border-sky-100 px-2 py-3 text-center text-[10px] leading-4 text-slate-400">没有直接上游表</p>}
                    {upstream.length > 3 ? <div className="mt-1 text-right text-[10px] text-slate-500">另有 {upstream.length - 3} 张，画布中可见</div> : null}
                  </div>
                  <div className="flex items-center justify-center text-violet-400"><ArrowRight className="h-5 w-5 rotate-90 md:rotate-0" /></div>
                  <div className="flex min-w-0 flex-col justify-center rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-center">
                    <span className="mx-auto mb-1 flex h-6 w-6 items-center justify-center rounded-md bg-white text-violet-700"><GitBranch className="h-3.5 w-3.5" /></span>
                    <span className="break-all font-mono text-xs font-bold leading-5 text-violet-950">{activeTable}</span>
                    <span className="mt-1 text-[10px] font-semibold text-violet-600">当前选中表</span>
                  </div>
                  <div className="flex items-center justify-center text-violet-400"><ArrowRight className="h-5 w-5 rotate-90 md:rotate-0" /></div>
                  <div className="min-w-0 rounded-lg border border-emerald-200 bg-white p-2">
                    <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold text-emerald-800"><ArrowDown className="h-3.5 w-3.5" />下游输出表</div>
                    {downstream.length ? <ul className="space-y-1">{downstream.slice(0, 3).map((edge, index) => <li key={`down-${edge.jobId}-${edge.statementIndex}-${edge.targetTable}-${index}`} className="rounded-md bg-emerald-50 px-2 py-1.5">
                      <button type="button" onClick={() => selectTable(edge.targetTable)} aria-label={`查看 ${edge.targetTable} 的血缘`} className="break-all text-left font-mono text-[11px] font-semibold leading-4 text-emerald-950 hover:text-emerald-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400">{edge.targetTable}</button>
                      <div className="mt-1 flex flex-wrap items-center gap-1 break-words text-[10px] text-slate-500">作业：<JobInfoLink jobId={edge.jobId} displayId={edge.jobDisplayId} name={edge.jobName || `#${edge.jobId}`} /><LineageModeIcon mode={edge.runtimeModeSnapshot} focusable /><span>· {jobStatusLabel(edge.status)}</span><LineageRealtimeIndicator refreshSeconds={30} focusable /></div>
                    </li>)}</ul> : <p className="rounded-lg border border-dashed border-emerald-100 px-2 py-3 text-center text-[10px] leading-4 text-slate-400">没有直接下游表</p>}
                    {downstream.length > 3 ? <div className="mt-1 text-right text-[10px] text-slate-500">另有 {downstream.length - 3} 张，画布中可见</div> : null}
                  </div>
                </div>
              </details>

              <section className="order-2 flex min-h-0 flex-1 flex-col">
                <div className="mb-2 flex shrink-0 items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-violet-900"><span className="flex h-7 w-7 items-center justify-center rounded-lg bg-violet-100 text-violet-700"><GitBranch className="h-3.5 w-3.5" /></span>涉及的完整血缘路径</div>
                  <span className="text-[10px] text-slate-400">点击节点查看 · Shift / Ctrl / ⌘ 多选</span>
                </div>
                {activePathFilterTables.length ? <div className="mb-2 flex shrink-0 flex-wrap items-center gap-2 text-[11px] text-amber-800">
                  <span>已选 {activePathFilterTables.length} 张表，显示共同血缘：</span>
                  {activePathFilterTables.map((table) => <button key={table} type="button" onClick={() => togglePathFilterTable(table)} className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 font-mono hover:bg-amber-100">{table} ×</button>)}
                  <button type="button" onClick={() => setPathFilterTables([])} className="rounded px-2 py-1 font-semibold text-slate-500 underline hover:text-slate-800">清除筛选</button>
                </div> : null}
                {pathEdges.length ? <LineageCanvas edges={pathEdges} selectedTable={activeTable} pathFilterTables={activePathFilterTables} onSelectTable={selectTable} onTogglePathFilter={togglePathFilterTable} /> : <p className="flex min-h-0 flex-1 items-center justify-center rounded-lg border border-dashed border-border px-4 py-8 text-center text-xs text-slate-400">{activePathFilterTables.length ? '所选表之间没有共同的血缘路径，请取消部分选择。' : '该表目前没有已保存的上下游关系'}</p>}
              </section>
            </div>
          </div>
          </>}
        </main>
      </div>
  </Modal>;
}
