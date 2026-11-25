'use client';

import { Modal, Tooltip } from '@/components/ui';
import { useListJobLineage, type JobLineageResponse } from '@/shared/api';
import { toast } from '@/lib/toast';
import { Activity, Check, Copy, ExternalLink, FileCode2, GitBranch, Layers3, ListOrdered, Loader2, Maximize, Minus, Plus, RefreshCw, RotateCcw, Search, X } from 'lucide-react';
import Image from 'next/image';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { jobStatusLabel, runtimeModeLabel } from '@/shared/domain/job-labels';
import { LineageModeIcon, LineageRealtimeIndicator } from './lineage-job-indicators';

type Edge = JobLineageResponse & { sourceTable: string; targetTable: string };
type RuntimeModeFilter = 'ALL' | 'STREAMING' | 'BATCH' | 'UNKNOWN';
type LineageView = 'ALL' | 'JOBS' | 'TABLES';
type DirectoryJob = { id: number; displayId: number; name: string; status?: string; runtimeModeSnapshot?: string; sourceTables: string[]; targetTables: string[] };

function jobHref(jobId?: number, displayId?: number) {
  const id = displayId ?? jobId;
  if (!id || id < 1) return null;
  return jobId != null && jobId < 0
    ? `/resource-center?tab=debezium&jobId=${id}`
    : `/development?view=develop&jobId=${id}`;
}

type CanvasNode = {
  key: string;
  kind: 'table' | 'job';
  label: string;
  jobId?: number;
  jobType?: string;
  displayId?: number;
  runtimeModeSnapshot?: string;
  status?: string;
  level: number;
  row: number;
  startupLevel?: number;
  blocked?: boolean;
};

function lineageJobType(jobType?: string, jobId?: number) {
  const type = jobType?.toUpperCase() || (jobId != null && jobId < 0 ? 'DEBEZIUM' : '');
  if (type === 'DEBEZIUM') return { label: 'Debezium CDC', Icon: FileCode2, iconSrc: '/icons/debezium.svg', tone: 'text-teal-700' };
  if (type === 'SQL') return { label: 'Flink SQL', Icon: FileCode2, iconSrc: '/icons/flink-sql.svg', tone: 'text-blue-700' };
  if (type === 'JAR') return { label: 'Flink JAR', Icon: FileCode2, iconSrc: '/icons/flink-jar.svg', tone: 'text-violet-700' };
  return { label: type || '未知类型', Icon: FileCode2, iconSrc: undefined, tone: 'text-slate-600' };
}

type CanvasLink = {
  key: string;
  source: string;
  target: string;
};

function buildLineageCanvas(edges: Edge[], selectedTable: string, selectedJobIds: number[], view: LineageView) {
  const nodes = new Map<string, Omit<CanvasNode, 'level' | 'row'>>();
  const links = new Map<string, CanvasLink>();
  const addLink = (source: string, target: string) => {
    const key = `${source}->${target}`;
    if (!links.has(key)) links.set(key, { key, source, target });
  };
  const addJobNode = (edge: Edge) => {
    const jobKey = `job:${edge.jobId ?? edge.jobName ?? 'unknown'}`;
    nodes.set(jobKey, {
      key: jobKey,
      kind: 'job',
      label: edge.jobName || `作业 #${edge.jobId}`,
      jobId: edge.jobId,
      jobType: edge.jobType,
      displayId: edge.jobDisplayId ?? edge.jobId,
      runtimeModeSnapshot: edge.runtimeModeSnapshot,
      status: edge.status,
    });
    return jobKey;
  };
  if (view === 'TABLES') {
    edges.forEach((edge) => {
      const sourceKey = `table:${edge.sourceTable}`;
      const targetKey = `table:${edge.targetTable}`;
      nodes.set(sourceKey, { key: sourceKey, kind: 'table', label: edge.sourceTable });
      nodes.set(targetKey, { key: targetKey, kind: 'table', label: edge.targetTable });
      addLink(sourceKey, targetKey);
    });
  } else if (view === 'JOBS') {
    edges.forEach(addJobNode);
    edges.forEach((upstream) => edges.forEach((downstream) => {
      if (upstream.jobId == null || downstream.jobId == null || upstream.jobId === downstream.jobId || upstream.targetTable !== downstream.sourceTable) return;
      addLink(addJobNode(upstream), addJobNode(downstream));
    }));
  } else edges.forEach((edge) => {
    const sourceKey = `table:${edge.sourceTable}`;
    const targetKey = `table:${edge.targetTable}`;
    nodes.set(sourceKey, { key: sourceKey, kind: 'table', label: edge.sourceTable });
    nodes.set(targetKey, { key: targetKey, kind: 'table', label: edge.targetTable });
    const jobKey = addJobNode(edge);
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
  const blockedKeys = new Set<string>();
  nodes.forEach((_, key) => {
    if (!visited.has(key)) {
      levels.set(key, lastLevel + 1);
      blockedKeys.add(key);
    }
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
    const aFocused = nodes.get(a)?.kind === 'job' && selectedJobIds.includes(nodes.get(a)?.jobId ?? Number.NaN);
    const bFocused = nodes.get(b)?.kind === 'job' && selectedJobIds.includes(nodes.get(b)?.jobId ?? Number.NaN);
    if (aSelected !== bSelected) return aSelected ? -1 : 1;
    if (aFocused !== bFocused) return aFocused ? -1 : 1;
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
      const aFocused = nodes.get(a)?.kind === 'job' && selectedJobIds.includes(nodes.get(a)?.jobId ?? Number.NaN);
      const bFocused = nodes.get(b)?.kind === 'job' && selectedJobIds.includes(nodes.get(b)?.jobId ?? Number.NaN);
      if (aSelected !== bSelected) return aSelected ? -1 : 1;
      if (aFocused !== bFocused) return aFocused ? -1 : 1;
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
    keys.forEach((key, row) => {
      const node = nodes.get(key)!;
      positioned.push({
        ...node,
        level,
        row,
        blocked: blockedKeys.has(key),
        startupLevel: node.kind === 'job' ? Math.max(1, Math.ceil(level / 2)) : undefined,
      });
    });
  });
  return { nodes: positioned, links: [...links.values()] };
}

function LineageCanvas({ edges, focusedEdges, relatedEdges, selectedTable, pathFilterTables, selectedJobIds, view, onSelectTable, onSelectJob, onTogglePathFilter, onFocusJobs }: {
  edges: Edge[];
  focusedEdges: Edge[] | null;
  view: LineageView;
  relatedEdges: Edge[];
  selectedTable: string;
  pathFilterTables: string[];
  selectedJobIds: number[];
  onSelectTable: (table: string) => void;
  onSelectJob: (jobId: number) => void;
  onTogglePathFilter: (table: string) => void;
  onFocusJobs?: (table: string, jobIds: number[]) => void;
}) {
  const canvasContainerRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ x: number; y: number; scrollLeft: number; scrollTop: number; pointerId: number; moved: boolean } | null>(null);
  const suppressClickRef = useRef(false);
  const [dragging, setDragging] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [copiedTable, setCopiedTable] = useState<string | null>(null);
  const [hoveredLinkKey, setHoveredLinkKey] = useState<string | null>(null);
  const graph = useMemo(() => buildLineageCanvas(edges, selectedTable, selectedJobIds, view), [edges, selectedJobIds, selectedTable, view]);
  const focusedLinkKeys = useMemo(() => {
    if (!focusedEdges) return null;
    const keys = new Set<string>();
    focusedEdges.forEach((edge) => {
      const jobKey = `job:${edge.jobId ?? edge.jobName ?? 'unknown'}`;
      keys.add(`table:${edge.sourceTable}->${jobKey}`);
      keys.add(`${jobKey}->table:${edge.targetTable}`);
    });
    return keys;
  }, [focusedEdges]);
  const jobIdsByTable = useMemo(() => {
    const jobsByTable = new Map<string, Set<number>>();
    relatedEdges.forEach((edge) => {
      if (edge.jobId == null) return;
      [edge.sourceTable, edge.targetTable].forEach((table) => {
        const jobs = jobsByTable.get(table) ?? new Set<number>();
        jobs.add(edge.jobId!);
        jobsByTable.set(table, jobs);
      });
    });
    return new Map([...jobsByTable].map(([table, jobIds]) => [table, [...jobIds]]));
  }, [relatedEdges]);
  const nodeWidth = 220;
  const columnGap = 112;
  const nodeHeight = 128;
  const rowGap = 44;
  const left = 160;
  const panMargin = 500;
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
    if (!viewport) return;
    const boundedZoom = Math.max(0.1, Math.min(2, Math.round(nextZoom * 100) / 100));
    if (boundedZoom === zoom) return;
    const rect = viewport.getBoundingClientRect();
    const offsetX = (clientX ?? rect.left + rect.width / 2) - rect.left;
    const offsetY = (clientY ?? rect.top + rect.height / 2) - rect.top;
    const graphX = (viewport.scrollLeft + offsetX) / zoom - panMargin;
    const graphY = (viewport.scrollTop + offsetY) / zoom - panMargin;
    setZoom(boundedZoom);
    window.requestAnimationFrame(() => {
      viewport.scrollLeft = (graphX + panMargin) * boundedZoom - offsetX;
      viewport.scrollTop = (graphY + panMargin) * boundedZoom - offsetY;
    });
  };

  const fitCanvas = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const availableWidth = Math.max(1, viewport.clientWidth - 24);
    const availableHeight = Math.max(1, viewport.clientHeight - 24);
    const fittedZoom = Math.max(0.1, Math.min(1, availableWidth / width, availableHeight / height));
    setZoom(fittedZoom);
    window.requestAnimationFrame(() => {
      viewport.scrollTo({
        left: Math.max(0, panMargin * fittedZoom - (viewport.clientWidth - width * fittedZoom) / 2),
        top: Math.max(0, panMargin * fittedZoom - (viewport.clientHeight - height * fittedZoom) / 2),
        behavior: 'smooth',
      });
    });
  }, [height, panMargin, width]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(fitCanvas);
    const container = canvasContainerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return () => window.cancelAnimationFrame(frame);
    const resizeObserver = new ResizeObserver(() => fitCanvas());
    resizeObserver.observe(container);
    return () => {
      window.cancelAnimationFrame(frame);
      resizeObserver.disconnect();
    };
  }, [edges, fitCanvas, selectedTable]);

  return <div ref={canvasContainerRef} className="relative h-full min-h-0 w-full overflow-hidden rounded-xl border border-border-subtle bg-slate-50/70">
    <div
    ref={viewportRef}
    className={`scrollbar-hide absolute inset-0 overflow-auto ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
    style={{ touchAction: 'none' }}
    onPointerDown={(event) => {
      if (event.button !== 0 || (event.target instanceof Element && event.target.closest('button, a, [data-canvas-controls]'))) return;
      const viewport = viewportRef.current;
      if (!viewport) return;
      suppressClickRef.current = false;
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
      viewport.scrollLeft = drag.scrollLeft - deltaX;
      viewport.scrollTop = drag.scrollTop - deltaY;
      event.preventDefault();
    }}
    onPointerUp={(event) => {
      const didMove = dragRef.current?.moved ?? false;
      dragRef.current = null;
      setDragging(false);
      if (didMove) {
        suppressClickRef.current = true;
      }
      if (viewportRef.current?.hasPointerCapture(event.pointerId)) viewportRef.current.releasePointerCapture(event.pointerId);
    }}
    onPointerCancel={(event) => {
      dragRef.current = null;
      setDragging(false);
      if (viewportRef.current?.hasPointerCapture(event.pointerId)) viewportRef.current.releasePointerCapture(event.pointerId);
    }}
    onClickCapture={(event) => {
      if (!suppressClickRef.current) return;
      suppressClickRef.current = false;
      event.preventDefault();
      event.stopPropagation();
    }}
    onWheel={(event) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        zoomAround(zoom + (event.deltaY < 0 ? 0.1 : -0.1), event.clientX, event.clientY);
        return;
      }
      if (!event.shiftKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      if (!viewportRef.current) return;
      viewportRef.current.scrollLeft += event.deltaY;
      event.preventDefault();
    }}
  >
    <div className="relative" style={{ width: (width + panMargin * 2) * zoom, height: (height + panMargin * 2) * zoom, minWidth: '100%', minHeight: '100%' }}>
      <div className="absolute left-0 top-0 origin-top-left" style={{ left: `max(${panMargin * zoom}px, calc((100% - ${width * zoom}px) / 2))`, top: `max(${panMargin * zoom}px, calc((100% - ${height * zoom}px) / 2))`, width, height, transform: `scale(${zoom})` }}>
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
          const focused = focusedLinkKeys?.has(link.key) ?? true;
          return <g key={link.key}>
            <path d={path} fill="none" stroke={hovered ? '#5b21b6' : focused ? '#928bd0' : '#cbd5e1'} strokeWidth={hovered ? 3 : focused ? 1.5 : 1} strokeOpacity={hovered ? 1 : focused ? 0.88 : 0.42} strokeLinecap="round" markerEnd="url(#lineage-canvas-arrow)" pointerEvents="stroke" className="cursor-pointer" onPointerEnter={() => setHoveredLinkKey(link.key)} onPointerLeave={() => setHoveredLinkKey((current) => current === link.key ? null : current)} aria-label={`血缘连线：${from.label} → ${to.label}`}><title>{`${from.label} → ${to.label}`}</title></path>
          </g>;
        })}
      </svg>
      {graph.nodes.map((node) => {
        const { x, y } = position(node);
        const pathSelected = node.kind === 'table' && pathFilterTables.includes(node.label);
        const currentSelected = node.kind === 'table' && node.label === selectedTable;
        if (node.kind === 'job') {
          const href = jobHref(node.jobId, node.displayId);
          const focused = node.jobId != null && selectedJobIds.includes(node.jobId);
          const typeMark = lineageJobType(node.jobType, node.jobId);
          return <div key={node.key} className={`absolute rounded-xl border shadow-sm transition hover:shadow-md ${node.blocked ? 'border-rose-300 bg-rose-50' : focused ? 'border-violet-500 bg-violet-100 ring-2 ring-violet-300 shadow-md' : 'border-slate-200 bg-slate-50'}`} style={{ left: x, top: y, width: nodeWidth, height: nodeHeight }}>
            <button type="button" onClick={() => node.jobId != null && onSelectJob(node.jobId)} aria-pressed={focused} className={`flex h-full w-full flex-col justify-center rounded-xl px-3 py-3 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${focused ? 'hover:bg-violet-200' : 'hover:bg-slate-100'}`} aria-label={`${typeMark.label}：${node.label}，启动层级 ${node.startupLevel ?? '未知'}，${runtimeModeLabel(node.runtimeModeSnapshot, 'long')}，${jobStatusLabel(node.status)}${node.blocked ? '，循环依赖或受阻' : ''}；点击可多选聚焦`}>
              <span className={`mb-1 inline-flex items-center justify-center gap-1 text-[9px] font-bold uppercase tracking-wide ${node.blocked ? 'text-rose-600' : focused ? 'text-violet-800' : 'text-slate-500'}`}><span className={`inline-flex items-center ${typeMark.tone}`}>{typeMark.iconSrc ? <Image src={typeMark.iconSrc} width={16} height={16} alt="" aria-hidden="true" draggable={false} unoptimized className="h-4 w-4 object-contain" /> : <typeMark.Icon className="h-4 w-4" aria-hidden="true" />}</span> · 启动层级 {node.startupLevel ?? '—'}</span>
              <span className={`line-clamp-2 break-all text-[11px] font-bold leading-4 ${focused ? 'text-violet-950' : 'text-slate-800'}`}>{node.label}</span>
              <span className={`mt-2 flex flex-wrap items-center justify-center gap-2 text-[10px] font-semibold ${focused ? 'text-violet-800' : 'text-slate-600'}`}><LineageModeIcon mode={node.runtimeModeSnapshot} className="h-4 w-4" /><span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 ${node.blocked ? 'bg-rose-100 text-rose-700' : focused ? 'bg-white text-violet-800' : 'bg-white text-slate-600'}`}>{node.blocked ? '循环/受阻' : jobStatusLabel(node.status)}<LineageRealtimeIndicator refreshSeconds={30} /></span></span>
            </button>
            {href ? <a href={href} target="_blank" rel="noopener noreferrer" onPointerDown={(event) => event.stopPropagation()} aria-label={`打开作业：${node.label}`} className="absolute right-2 top-2 inline-flex h-6 w-6 items-center justify-center rounded-md bg-white/90 text-indigo-600 shadow-sm hover:bg-indigo-100 hover:text-indigo-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"><ExternalLink className="h-3.5 w-3.5" /></a> : null}
          </div>;
        }
        return <div key={node.key} className={`absolute rounded-xl border shadow-sm transition hover:shadow-md ${pathSelected ? 'border-amber-400 bg-amber-50 ring-2 ring-amber-200' : currentSelected ? 'border-violet-400 bg-violet-50 ring-2 ring-violet-200' : 'border-slate-200 bg-white'}`} style={{ left: x, top: y, width: nodeWidth, height: nodeHeight }}>
          <button type="button" onClick={(event) => {
            if (event.shiftKey || event.ctrlKey || event.metaKey) onTogglePathFilter(node.label);
            else onSelectTable(node.label);
          }} aria-label={`${pathSelected ? '取消聚焦' : '聚焦'} ${node.label} 的血缘；点击其他节点可多选`} aria-pressed={pathSelected} className="flex h-full w-full cursor-grab flex-col justify-center rounded-xl px-3 py-2.5 pr-10 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400">
          <span className={`mb-1 text-[9px] font-bold uppercase tracking-wide ${pathSelected || currentSelected ? 'text-violet-700' : 'text-slate-400'}`}>{pathSelected || currentSelected ? '已选 · 表' : '表'}</span>
          <span className={`break-all font-mono text-[11px] font-semibold leading-4 ${pathSelected || currentSelected ? 'text-violet-950' : 'text-slate-700'}`}>{node.label}</span>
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
          {onFocusJobs ? <Tooltip asChild content="聚焦读写该表的作业" side="top">
            <button type="button" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => {
              event.stopPropagation();
              const jobIds = jobIdsByTable.get(node.label) ?? [];
              onFocusJobs(node.label, jobIds);
            }} aria-label={`聚焦读写 ${node.label} 的作业`} className="absolute right-9 top-2 inline-flex h-6 w-6 items-center justify-center rounded-md bg-white/90 text-violet-600 shadow-sm hover:bg-violet-100 hover:text-violet-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400">
              <ListOrdered className="h-3.5 w-3.5" />
            </button>
          </Tooltip> : null}
        </div>;
      })}
      </div>
    </div>
    </div>
    <div data-canvas-controls className="absolute bottom-3 right-3 z-10 inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-white/95 p-1 shadow-md">
      <span className="hidden px-2 text-[10px] text-slate-400 sm:inline">⌘/Ctrl + 滚轮</span>
      <button type="button" onClick={() => zoomAround(zoom - 0.1)} disabled={zoom <= 0.1} aria-label="缩小画布" className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"><Minus className="h-4 w-4" /></button>
      <span className="min-w-12 text-center text-xs font-semibold tabular-nums text-slate-600">{Math.round(zoom * 100)}%</span>
      <button type="button" onClick={() => zoomAround(zoom + 0.1)} disabled={zoom >= 2} aria-label="放大画布" className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"><Plus className="h-4 w-4" /></button>
      <button type="button" onClick={fitCanvas} aria-label="适应完整血缘画布" className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-600 hover:bg-violet-100 hover:text-violet-800"><Maximize className="h-3.5 w-3.5" /></button>
      <button type="button" onClick={() => zoomAround(1)} disabled={zoom === 1} aria-label="重置画布缩放" className="ml-1 inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"><RotateCcw className="h-3.5 w-3.5" /></button>
    </div>
  </div>;
}

function createTableKeyResolver(edges: Edge[]) {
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
  return tableKey;
}

function collectPathEdges(selectedTables: string[], edges: Edge[]) {
  if (!selectedTables.length) return [];
  const tableKey = createTableKeyResolver(edges);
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

function lineageEdgeKey(edge: Edge) {
  return `${edge.jobId ?? 'unknown'}:${edge.statementIndex ?? ''}:${edge.sourceTable}:${edge.targetTable}`;
}

function collectJobLineageEdgeKeys(jobId: number, edges: Edge[]) {
  const seeds = edges.filter((edge) => edge.jobId === jobId);
  if (!seeds.length) return new Set<string>();

  const tableKey = createTableKeyResolver(edges);
  const upstreamByTarget = new Map<string, Edge[]>();
  const downstreamBySource = new Map<string, Edge[]>();
  edges.forEach((edge) => {
    const sourceKey = tableKey(edge.sourceTable);
    const targetKey = tableKey(edge.targetTable);
    const upstream = upstreamByTarget.get(targetKey) ?? [];
    upstream.push(edge);
    upstreamByTarget.set(targetKey, upstream);
    const downstream = downstreamBySource.get(sourceKey) ?? [];
    downstream.push(edge);
    downstreamBySource.set(sourceKey, downstream);
  });

  const included = new Set(seeds.map(lineageEdgeKey));
  const walk = (startTables: string[], adjacency: Map<string, Edge[]>, nextTable: (edge: Edge) => string) => {
    const visitedTables = new Set(startTables.map(tableKey));
    const queue = [...startTables];
    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      const currentTableKey = tableKey(queue[cursor]);
      for (const edge of adjacency.get(currentTableKey) ?? []) {
        included.add(lineageEdgeKey(edge));
        const next = nextTable(edge);
        const nextKey = tableKey(next);
        if (visitedTables.has(nextKey)) continue;
        visitedTables.add(nextKey);
        queue.push(next);
      }
    }
  };

  walk(seeds.map((edge) => edge.sourceTable), upstreamByTarget, (edge) => edge.sourceTable);
  walk(seeds.map((edge) => edge.targetTable), downstreamBySource, (edge) => edge.targetTable);
  return included;
}

export function SqlLineagePluginPanel({ open, onOpenChange, initialTable, initialJobId, title = '数据血缘' }: { open: boolean; onOpenChange: (open: boolean) => void; initialTable?: string; initialJobId?: number | null; title?: string }) {
  const query = useListJobLineage({ query: { enabled: open, refetchInterval: open ? 30_000 : false, staleTime: 0 } });
  const [selectedTableState, setSelectedTable] = useState(initialTable ?? '');
  const [focusedJobIds, setFocusedJobIds] = useState<number[]>(() => initialJobId == null ? [] : [initialJobId]);
  const [pathFilterTables, setPathFilterTables] = useState<string[]>([]);
  const [showAllEdges, setShowAllEdges] = useState(initialJobId == null && !initialTable);
  const [searchText, setSearchText] = useState('');
  const [runtimeModeFilter, setRuntimeModeFilter] = useState<RuntimeModeFilter>('ALL');
  const [lineageView, setLineageView] = useState<LineageView>('JOBS');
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
  const jobs = useMemo(() => {
    const jobsById = new Map<number, DirectoryJob>();
    filteredEdges.forEach((edge) => {
      if (edge.jobId == null) return;
      const job = jobsById.get(edge.jobId) ?? {
        id: edge.jobId,
        displayId: edge.jobDisplayId ?? edge.jobId,
        name: edge.jobName || `作业 #${edge.jobId}`,
        status: edge.status,
        runtimeModeSnapshot: edge.runtimeModeSnapshot,
        sourceTables: [],
        targetTables: [],
      };
      if (!job.sourceTables.includes(edge.sourceTable)) job.sourceTables.push(edge.sourceTable);
      if (!job.targetTables.includes(edge.targetTable)) job.targetTables.push(edge.targetTable);
      job.status = edge.status ?? job.status;
      job.runtimeModeSnapshot = edge.runtimeModeSnapshot ?? job.runtimeModeSnapshot;
      jobsById.set(edge.jobId, job);
    });
    return [...jobsById.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
  }, [filteredEdges]);
  const searchEdges = useMemo(() => {
    const keyword = searchText.trim().toLocaleLowerCase();
    if (!keyword) return filteredEdges;
    const matchingTables = tables.filter((table) => table.toLocaleLowerCase().includes(keyword));
    const matchingJobs = jobs.filter((job) => job.name.toLocaleLowerCase().includes(keyword) || String(job.displayId).includes(keyword));
    const results = new Map<string, Edge>();
    const add = (items: Edge[]) => items.forEach((edge) => results.set(`${edge.jobId ?? 'unknown'}:${edge.statementIndex ?? ''}:${edge.sourceTable}:${edge.targetTable}`, edge));
    matchingTables.forEach((table) => add(collectPathEdges([table], filteredEdges)));
    matchingJobs.forEach((job) => {
      const seeds = filteredEdges.filter((edge) => edge.jobId === job.id);
      add(seeds);
      [...new Set(seeds.flatMap((edge) => [edge.sourceTable, edge.targetTable]))].forEach((table) => add(collectPathEdges([table], filteredEdges)));
    });
    return [...results.values()];
  }, [filteredEdges, jobs, searchText, tables]);

  const focusedJobTable = focusedJobIds.length
    ? filteredEdges.find((edge) => edge.jobId != null && focusedJobIds.includes(edge.jobId))?.targetTable
      ?? filteredEdges.find((edge) => edge.jobId != null && focusedJobIds.includes(edge.jobId))?.sourceTable
    : undefined;
  const selectedTable = tables.includes(selectedTableState)
    ? selectedTableState
    : focusedJobTable && tables.includes(focusedJobTable) ? focusedJobTable
      : initialTable && tables.includes(initialTable) ? initialTable : tables[0] ?? '';

  const activePathFilterTables = useMemo(() => pathFilterTables.filter((table) => tables.includes(table)), [pathFilterTables, tables]);

  const selectTable = (table: string) => {
    setSelectedTable(table);
    const next = activePathFilterTables.includes(table)
      ? activePathFilterTables.filter((selected) => selected !== table)
      : [...activePathFilterTables, table];
    setPathFilterTables(next);
    setShowAllEdges(next.length === 0 && focusedJobIds.length === 0);
  };
  const selectJob = (jobId: number) => {
    const next = focusedJobIds.includes(jobId)
      ? focusedJobIds.filter((selected) => selected !== jobId)
      : [...focusedJobIds, jobId];
    setFocusedJobIds(next);
    const jobEdge = filteredEdges.find((edge) => edge.jobId === jobId);
    if (jobEdge) setSelectedTable(jobEdge.targetTable || jobEdge.sourceTable);
    setShowAllEdges(next.length === 0 && activePathFilterTables.length === 0);
  };
  const focusJobsForTable = (table: string, jobIds: number[]) => {
    setSelectedTable(table);
    setFocusedJobIds([...new Set(jobIds)]);
    setPathFilterTables([]);
    setShowAllEdges(false);
  };
  const togglePathFilterTable = (table: string) => {
    selectTable(table);
  };
  const showAllBloodline = () => {
    setFocusedJobIds([]);
    setPathFilterTables([]);
    setShowAllEdges(true);
  };

  const selectedPathKeys = useMemo(() => {
    const paths: Set<string>[] = [];
    activePathFilterTables.forEach((table) => {
      paths.push(new Set(collectPathEdges([table], searchEdges).map(lineageEdgeKey)));
    });
    focusedJobIds.forEach((jobId) => {
      paths.push(collectJobLineageEdgeKeys(jobId, searchEdges));
    });
    if (!paths.length) return null;
    return paths.slice(1).reduce((intersection, path) => new Set([...intersection].filter((key) => path.has(key))), paths[0]);
  }, [activePathFilterTables, searchEdges, focusedJobIds]);
  const focusedPathEdges = useMemo(() => {
    if (showAllEdges || (!activePathFilterTables.length && !focusedJobIds.length)) return null;
    if (selectedPathKeys) {
      return searchEdges.filter((edge) => selectedPathKeys.has(lineageEdgeKey(edge)));
    }
    return selectedTable ? collectPathEdges([selectedTable], searchEdges) : [];
  }, [activePathFilterTables.length, focusedJobIds.length, searchEdges, selectedPathKeys, selectedTable, showAllEdges]);
  const focusedPathCount = focusedPathEdges?.length ?? searchEdges.length;
  const canvasKey = [lineageView, searchText, runtimeModeFilter, showAllEdges ? 'all' : 'focused', activePathFilterTables.join(','), focusedJobIds.join(',')].join(':');

  return <Modal
    open={open}
    onOpenChange={onOpenChange}
    title={title}
    description="表与作业合并展示；启动层级根据已保存 SQL 血缘推导。"
    size="fullscreen"
    showFooter={false}
    bodyClassName="flex min-h-0 flex-1 flex-col overflow-hidden p-0"
    className="h-[98vh] max-h-[98vh] max-w-[99vw]"
  >
    <div className="flex min-h-0 flex-1 flex-col">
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
          <div className="flex min-h-0 flex-1 flex-col p-1.5 sm:p-2">
              <section className="flex min-h-0 flex-1 flex-col">
                <div className="mb-1 flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-border-subtle pb-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-violet-900"><GitBranch className="h-3.5 w-3.5" />完整数据血缘 <span className="font-normal text-slate-400">{searchText.trim() ? `搜索结果 ${focusedPathCount}` : `关系 ${focusedPathCount}`}</span></div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-0.5 rounded-md border border-border-subtle bg-white p-0.5" role="group" aria-label="血缘视图">
                      {([['ALL', '全部'], ['JOBS', '作业'], ['TABLES', '表']] as const).map(([value, label]) => <button key={value} type="button" onClick={() => setLineageView(value)} aria-pressed={lineageView === value} className={`h-7 rounded px-2 text-[10px] font-semibold transition ${lineageView === value ? 'bg-violet-100 text-violet-800' : 'text-slate-500 hover:bg-slate-50'}`}>{label}</button>)}
                    </div>
                    <div className="relative block w-48 max-w-[42vw]">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input value={searchText} onChange={(event) => { setSearchText(event.target.value); setFocusedJobIds([]); setPathFilterTables([]); setShowAllEdges(true); }} placeholder="搜索表或作业，画布内筛选" aria-label="搜索表或作业并过滤血缘画布" className="h-8 w-full rounded-md border border-border bg-white pl-8 pr-8 text-xs outline-none focus:border-violet-300 focus:ring-2 focus:ring-violet-100" />
                      {searchText ? <Tooltip asChild content="清空搜索" side="top"><button type="button" onClick={() => { setSearchText(''); setFocusedJobIds([]); setPathFilterTables([]); setShowAllEdges(true); }} aria-label="清空搜索" className="absolute right-1 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"><X className="h-3.5 w-3.5" aria-hidden="true" /></button></Tooltip> : null}
                    </div>
                    <div className="flex items-center gap-1 rounded-md border border-border-subtle bg-white p-0.5" aria-label="按作业模式筛选">
                      {([['ALL', '全部'], ['STREAMING', '流'], ['BATCH', '批'], ['UNKNOWN', '未知']] as const).map(([value, label]) => (
                        <Tooltip key={value} asChild content={value === 'STREAMING' ? '流处理作业' : value === 'BATCH' ? '批处理作业' : value === 'UNKNOWN' ? '模式未知的作业' : '显示全部作业'} side="top"><button type="button" onClick={() => setRuntimeModeFilter(value)} aria-label={value === 'STREAMING' ? '按流处理筛选' : value === 'BATCH' ? '按批处理筛选' : value === 'UNKNOWN' ? '按模式未知筛选' : '显示全部模式'} aria-pressed={runtimeModeFilter === value} className={`inline-flex h-7 items-center justify-center rounded px-2 text-[10px] font-semibold transition ${runtimeModeFilter === value ? 'bg-violet-100 text-violet-800' : 'text-slate-500 hover:bg-slate-50'}`}>{value === 'STREAMING' ? <Activity className="h-3 w-3" aria-hidden="true" /> : value === 'BATCH' ? <Layers3 className="h-3 w-3" aria-hidden="true" /> : label}</button></Tooltip>
                      ))}
                    </div>
                    <button type="button" onClick={() => void query.refetch()} disabled={query.isFetching} aria-label="刷新血缘" className="inline-flex h-7 w-7 items-center justify-center rounded border border-border-subtle bg-white text-slate-500 hover:bg-slate-50 disabled:opacity-50"><RefreshCw className={`h-3.5 w-3.5 ${query.isFetching ? 'animate-spin' : ''}`} /></button>
                    <button type="button" onClick={showAllBloodline} disabled={showAllEdges && !activePathFilterTables.length && !focusedJobIds.length} className="rounded border border-violet-200 bg-white px-2 py-1 text-[10px] font-semibold text-violet-700 hover:bg-violet-50 disabled:text-slate-400">全部血缘</button>
                  </div>
                </div>
                {focusedJobIds.length ? <div className="mb-1 flex flex-wrap items-center gap-1 text-[10px] text-violet-800">
                  <span className="shrink-0">聚焦作业 · {focusedJobIds.length}</span>
                  {[...new Set(focusedJobIds)].map((jobId) => {
                    const job = filteredEdges.find((edge) => edge.jobId === jobId);
                    return <span key={`${jobId}:${job?.jobType ?? 'unknown'}:${job?.jobName ?? ''}`} className="max-w-56 truncate rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5" title={job?.jobName || `作业 #${jobId}`}>{job?.jobName || `作业 #${jobId}`}</span>;
                  })}
                  <button type="button" onClick={() => { setFocusedJobIds([]); setShowAllEdges(activePathFilterTables.length === 0); }} className="rounded px-1 py-0.5 font-semibold text-slate-500 underline hover:text-slate-800">清除</button>
                </div> : null}
                {activePathFilterTables.length ? <div className="mb-1 flex flex-wrap items-center gap-1 text-[10px] text-amber-800">
                  <span>已选 {activePathFilterTables.length} 张表，显示共同血缘：</span>
                  {activePathFilterTables.map((table) => <button key={table} type="button" onClick={() => togglePathFilterTable(table)} className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 font-mono hover:bg-amber-100">{table} ×</button>)}
                  <button type="button" onClick={() => setPathFilterTables([])} className="rounded px-2 py-1 font-semibold text-slate-500 underline hover:text-slate-800">清除筛选</button>
                </div> : null}
                <div className="relative min-h-0 flex-1">
                  {focusedPathEdges?.length ? <LineageCanvas key={`${canvasKey}:focused`} edges={focusedPathEdges} focusedEdges={null} relatedEdges={searchEdges} view={lineageView} selectedTable={showAllEdges || !activePathFilterTables.includes(selectedTable) ? '' : selectedTable} selectedJobIds={focusedJobIds} pathFilterTables={activePathFilterTables} onSelectTable={selectTable} onSelectJob={selectJob} onTogglePathFilter={togglePathFilterTable} onFocusJobs={focusJobsForTable} />
                    : !focusedPathEdges && searchEdges.length ? <LineageCanvas key={`${canvasKey}:all`} edges={searchEdges} focusedEdges={null} relatedEdges={searchEdges} view={lineageView} selectedTable={showAllEdges || !activePathFilterTables.includes(selectedTable) ? '' : selectedTable} selectedJobIds={focusedJobIds} pathFilterTables={activePathFilterTables} onSelectTable={selectTable} onSelectJob={selectJob} onTogglePathFilter={togglePathFilterTable} onFocusJobs={focusJobsForTable} />
                      : <div className="flex h-full flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border px-4 py-8 text-center text-xs text-slate-500">
                        <span>{focusedPathEdges ? '所选节点之间没有共同的血缘路径。' : searchText.trim() ? '没有匹配的血缘结果' : '该表目前没有已保存的上下游关系'}</span>
                        {(focusedPathEdges || searchText.trim()) ? <button type="button" onClick={focusedPathEdges ? showAllBloodline : () => setSearchText('')} className="rounded-md border border-violet-200 bg-white px-3 py-1.5 font-semibold text-violet-700 hover:bg-violet-50">{focusedPathEdges ? '显示全部血缘' : '清除搜索'}</button> : null}
                      </div>}
                </div>
              </section>
          </div>
          </>}
        </main>
      </div>
  </Modal>;
}
