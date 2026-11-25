'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useListDebeziumCdcJobs, useListJobLineage, type JobLineageResponse } from '@/shared/api';
import { Activity, AlertTriangle, ArrowRight, Check, Copy, ExternalLink, FileCode2, Layers3, ListOrdered, Loader2, Maximize, Minus, Plus, Search } from 'lucide-react';
import { Modal, Tooltip } from '@/components/ui';
import { toast } from '@/lib/toast';
import { LineageModeIcon, LineageRealtimeIndicator } from './lineage-job-indicators';
import { clampLineageZoom, LINEAGE_FIT_ZOOM_MAX, LINEAGE_PAN_SPEED, LINEAGE_ZOOM_MAX, LINEAGE_ZOOM_MIN, LINEAGE_ZOOM_STEP, lineageWheelZoom, useLineageCanvasSpacePan } from './use-lineage-canvas-space-pan';
import { jobStatusLabel } from '@/shared/domain/job-labels';
import Image from 'next/image';

type LineageEdge = JobLineageResponse & { sourceTable: string; targetTable: string };
type LineageJob = { id: number; displayId: number; name: string; jobType?: string; status?: string; runtimeModeSnapshot?: string; sourceTables: string[]; sourceTypes: string[]; targetTables: string[]; level: number; row: number; blocked: boolean };
type Dependency = { source: number; target: number; tables: string[] };
type LineageDirection = 'both' | 'upstream' | 'downstream';

function lineageEdgeKey(edge: LineageEdge) {
  return `${edge.jobId ?? 'unknown'}:${edge.statementIndex ?? ''}:${edge.sourceTable}:${edge.targetTable}`;
}

function isDebeziumLineageEdge(edge: LineageEdge) {
  return edge.jobType?.toUpperCase() === 'DEBEZIUM' || (edge.jobId != null && edge.jobId < 0);
}

function createLineageTableKeyResolver(edges: LineageEdge[]) {
  const qualifiedTablesByLeaf = new Map<string, Set<string>>();
  edges.flatMap((edge) => [edge.sourceTable, edge.targetTable]).forEach((table) => {
    const normalized = table.trim().toLowerCase();
    if (!normalized.includes('.')) return;
    const leaf = normalized.split('.').at(-1) ?? normalized;
    const candidates = qualifiedTablesByLeaf.get(leaf) ?? new Set<string>();
    candidates.add(normalized);
    qualifiedTablesByLeaf.set(leaf, candidates);
  });
  return (table: string) => {
    const normalized = table.trim().toLowerCase();
    const leaf = normalized.split('.').at(-1) ?? normalized;
    const candidates = qualifiedTablesByLeaf.get(leaf);
    return candidates?.size === 1 ? [...candidates][0] : normalized;
  };
}

function lineagePathEdgeKeys(selectedJobId: number, edges: LineageEdge[], direction: LineageDirection) {
  const seeds = edges.filter((edge) => edge.jobId === selectedJobId);
  const included = new Set(seeds.map(lineageEdgeKey));
  if (!seeds.length) return included;

  const tableKey = createLineageTableKeyResolver(edges);
  const producersByTable = new Map<string, LineageEdge[]>();
  const consumersByTable = new Map<string, LineageEdge[]>();
  edges.forEach((edge) => {
    if (edge.jobId == null) return;
    const outputKey = tableKey(edge.targetTable);
    const producers = producersByTable.get(outputKey) ?? [];
    producers.push(edge);
    producersByTable.set(outputKey, producers);
    if (!isDebeziumLineageEdge(edge)) {
      const inputKey = tableKey(edge.sourceTable);
      const consumers = consumersByTable.get(inputKey) ?? [];
      consumers.push(edge);
      consumersByTable.set(inputKey, consumers);
    }
  });
  const walk = (startTables: string[], adjacency: Map<string, LineageEdge[]>, nextTable: (edge: LineageEdge) => string, canContinue: (edge: LineageEdge) => boolean = () => true) => {
    const visitedTables = new Set(startTables.map(tableKey));
    const queue = [...startTables];
    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      const currentKey = tableKey(queue[cursor]);
      for (const edge of adjacency.get(currentKey) ?? []) {
        included.add(lineageEdgeKey(edge));
        const next = nextTable(edge);
        if (!canContinue(edge)) continue;
        const nextKey = tableKey(next);
        if (visitedTables.has(nextKey)) continue;
        visitedTables.add(nextKey);
        queue.push(next);
      }
    }
  };
  if (direction !== 'downstream') walk(seeds.map((edge) => edge.sourceTable), producersByTable, (edge) => edge.sourceTable, (edge) => !isDebeziumLineageEdge(edge));
  if (direction !== 'upstream') walk(seeds.map((edge) => edge.targetTable), consumersByTable, (edge) => edge.targetTable);
  return included;
}

function jobSort(a: { id: number; name: string }, b: { id: number; name: string }) {
  return a.name.localeCompare(b.name) || a.id - b.id;
}

function orderJobsByDependencies(nodes: LineageJob[], dependencies: Dependency[]) {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const layers = new Map<number, number[]>();
  nodes.forEach((node) => {
    const layer = layers.get(node.level) ?? [];
    layer.push(node.id);
    layers.set(node.level, layer);
  });
  layers.forEach((ids) => ids.sort((a, b) => jobSort(nodeById.get(a)!, nodeById.get(b)!)));

  const incoming = new Map(nodes.map((node) => [node.id, [] as number[]]));
  const outgoing = new Map(nodes.map((node) => [node.id, [] as number[]]));
  dependencies.forEach(({ source, target }) => {
    incoming.get(target)?.push(source);
    outgoing.get(source)?.push(target);
  });
  const ranks = new Map<number, number>();
  const updateRanks = (level: number) => layers.get(level)?.forEach((id, row) => ranks.set(id, row));
  layers.forEach((_, level) => updateRanks(level));
  const sortLayer = (level: number, neighbors: Map<number, number[]>, isRelevant: (neighbor: LineageJob) => boolean) => {
    const ids = layers.get(level);
    if (!ids) return;
    const oldOrder = new Map(ids.map((id, row) => [id, row]));
    const averageRank = (id: number) => {
      const neighborRanks = (neighbors.get(id) ?? [])
        .map((neighborId) => nodeById.get(neighborId))
        .filter((neighbor): neighbor is LineageJob => Boolean(neighbor && isRelevant(neighbor)))
        .map((neighbor) => ranks.get(neighbor.id))
        .filter((rank): rank is number => rank != null);
      return neighborRanks.length
        ? neighborRanks.reduce((sum, rank) => sum + rank, 0) / neighborRanks.length
        : null;
    };
    ids.sort((a, b) => {
      const aRank = averageRank(a);
      const bRank = averageRank(b);
      if (aRank != null && bRank != null && aRank !== bRank) return aRank - bRank;
      if (aRank != null && bRank == null) return -1;
      if (aRank == null && bRank != null) return 1;
      return oldOrder.get(a)! - oldOrder.get(b)!;
    });
    updateRanks(level);
  };

  const maxLevel = Math.max(0, ...layers.keys());
  for (let pass = 0; pass < 4; pass += 1) {
    for (let level = 1; level <= maxLevel; level += 1) {
      sortLayer(level, incoming, (neighbor) => neighbor.level < level);
    }
    for (let level = maxLevel - 1; level >= 0; level -= 1) {
      sortLayer(level, outgoing, (neighbor) => neighbor.level > level);
    }
  }

  const rowsByLevel = new Map<number, number>();
  return [...layers.values()].flatMap((ids) => ids.map((id) => {
    const node = nodeById.get(id)!;
    const row = rowsByLevel.get(node.level) ?? 0;
    rowsByLevel.set(node.level, row + 1);
    return { ...node, row };
  }));
}

function jobSourceLabel(job: Pick<LineageJob, 'id' | 'sourceTypes' | 'sourceTables'>) {
  const source = job.sourceTypes.map((type) => type === 'SQLSERVER' ? 'SQL Server' : type === 'VALUES' ? '常量值' : type === 'LITERAL' ? '常量表达式' : type === 'UNKNOWN' ? '未识别来源' : type).join('、') || '未识别';
  return job.id < 0 ? `Debezium（${source}）` : source;
}

function jobTypeIcon(job: Pick<LineageJob, 'id' | 'jobType'>) {
  const type = job.jobType?.toUpperCase();
  if (type === 'SQL') return { src: '/icons/flink-sql.svg', label: 'Flink SQL' };
  if (type === 'JAR') return { src: '/icons/flink-jar.svg', label: 'Flink JAR' };
  if (type === 'DEBEZIUM' || job.id < 0) return { src: '/icons/debezium.svg', label: 'Debezium' };
  return null;
}

function jobDetailHref(job: Pick<LineageJob, 'id' | 'displayId'>) {
  return job.id < 0
    ? `/resource-center?tab=debezium&jobId=${job.displayId}`
    : `/development?view=develop&jobId=${job.displayId}`;
}

function TableListTooltip({ label, tables }: { label: string; tables: string[] }) {
  return <div className="w-[min(420px,80vw)] whitespace-normal text-left">
    <div className="mb-1 font-bold">{label}（{tables.length} 张）</div>
    {tables.length ? <div className="flex flex-col gap-1">{tables.map((table) => <div key={table} className="break-words font-mono text-[10px] leading-4 text-slate-200 [overflow-wrap:anywhere]">
      {table.split('.').map((part, index, parts) => <Fragment key={`${index}-${part}`}>{part}{index < parts.length - 1 ? <><span>.</span><wbr /></> : null}</Fragment>)}
    </div>)}</div> : <div className="text-slate-300">无</div>}
  </div>;
}

function deriveTopology(lineage: LineageEdge[], standaloneDebeziumJobs: Array<{ id: number; displayId: number; name: string; status?: string }> = []) {
  const jobsById = new Map<number, { id: number; displayId: number; name: string; jobType?: string; status?: string; runtimeModeSnapshot?: string; sourceTables: Set<string>; sourceTypes: Set<string>; targetTables: Set<string> }>();
  const sourcesByTable = new Map<string, Set<number>>();
  const targetsByTable = new Map<string, Set<number>>();
  standaloneDebeziumJobs.forEach((job) => {
    const id = -job.id;
    jobsById.set(id, {
      id,
      displayId: job.displayId,
      name: job.name,
      jobType: 'DEBEZIUM',
      status: job.status,
      runtimeModeSnapshot: 'STREAMING',
      sourceTables: new Set(),
      sourceTypes: new Set(),
      targetTables: new Set(),
    });
  });
  lineage.forEach((edge) => {
    if (edge.jobId == null) return;
    const existing = jobsById.get(edge.jobId);
    const job = existing ?? {
      id: edge.jobId,
      displayId: edge.jobDisplayId ?? edge.jobId,
      name: edge.jobName || `作业 #${edge.jobId}`,
      jobType: edge.jobType,
      status: edge.status,
      runtimeModeSnapshot: edge.runtimeModeSnapshot,
      sourceTables: new Set<string>(),
      sourceTypes: new Set<string>(),
      targetTables: new Set<string>(),
    };
    job.jobType = edge.jobType ?? job.jobType;
    job.status = edge.status ?? job.status;
    job.runtimeModeSnapshot = edge.runtimeModeSnapshot ?? job.runtimeModeSnapshot;
    job.sourceTables.add(edge.sourceTable);
    if (edge.sourceType) job.sourceTypes.add(edge.sourceType);
    job.targetTables.add(edge.targetTable);
    jobsById.set(edge.jobId, job);
    const isDebeziumSource = isDebeziumLineageEdge(edge);
    // Debezium captures external source tables and writes Kafka topics. Its
    // captured source table must not be treated as a downstream job input:
    // doing so can create reverse links back into the Debezium source node.
    if (!isDebeziumSource) {
      const sourceIds = sourcesByTable.get(edge.sourceTable) ?? new Set<number>();
      sourceIds.add(edge.jobId);
      sourcesByTable.set(edge.sourceTable, sourceIds);
    }
    const targetIds = targetsByTable.get(edge.targetTable) ?? new Set<number>();
    targetIds.add(edge.jobId);
    targetsByTable.set(edge.targetTable, targetIds);
  });

  const jobs = [...jobsById.values()].sort(jobSort);
  const outgoing = new Map<number, Set<number>>(jobs.map((job) => [job.id, new Set()]));
  const incomingCount = new Map<number, number>(jobs.map((job) => [job.id, 0]));
  const dependencyTables = new Map<string, Set<string>>();
  const canonicalTable = createLineageTableKeyResolver(lineage);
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
  const nodes: LineageJob[] = jobs.map((job) => {
    const level = levels.get(job.id) ?? 0;
    return {
      id: job.id,
      displayId: job.displayId,
      name: job.name,
      jobType: job.jobType,
      status: job.status,
      runtimeModeSnapshot: job.runtimeModeSnapshot,
      sourceTables: [...job.sourceTables].sort(),
      sourceTypes: [...job.sourceTypes].sort(),
      targetTables: [...job.targetTables].sort(),
      level,
      row: 0,
      blocked: blockedIds.has(job.id),
    };
  });
  const dependencies: Dependency[] = [...dependencyTables.entries()].map(([key, tables]) => {
    const [source, target] = key.split(':').map(Number);
    return { source, target, tables: [...tables].sort() };
  });

  const orderedNodes = orderJobsByDependencies(nodes, dependencies);
  return { nodes: orderedNodes, dependencies, tableKey: canonicalTable, blockedCount: blockedIds.size, levelCount: Math.max(1, ...nodes.map((node) => node.level + 1)) };
}

function assignVisibleLevels(nodes: LineageJob[], dependencies: Dependency[]) {
  const outgoing = new Map(nodes.map((node) => [node.id, [] as number[]]));
  const incoming = new Map(nodes.map((node) => [node.id, 0]));
  dependencies.forEach(({ source, target }) => {
    if (!outgoing.has(source) || !incoming.has(target)) return;
    outgoing.get(source)!.push(target);
    incoming.set(target, (incoming.get(target) ?? 0) + 1);
  });
  const levels = new Map(nodes.map((node) => [node.id, 0]));
  const queue = nodes.filter((node) => incoming.get(node.id) === 0).map((node) => node.id);
  const visited = new Set<number>();
  while (queue.length) {
    const source = queue.shift()!;
    visited.add(source);
    outgoing.get(source)?.forEach((target) => {
      levels.set(target, Math.max(levels.get(target) ?? 0, (levels.get(source) ?? 0) + 1));
      incoming.set(target, (incoming.get(target) ?? 0) - 1);
      if (incoming.get(target) === 0) queue.push(target);
    });
  }
  const lastLevel = Math.max(0, ...levels.values());
  nodes.forEach((node) => {
    if (!visited.has(node.id)) levels.set(node.id, lastLevel + 1);
  });
  // Cycles can leave the initially assigned level 0 empty (for example, when
  // every visible job belongs to a cycle). Reindex only levels that contain
  // visible jobs so the canvas never renders blank startup columns.
  const compactLevels = new Map(
    [...new Set(levels.values())].sort((a, b) => a - b).map((level, index) => [level, index]),
  );
  const leveledNodes = nodes.map((node) => {
    const level = compactLevels.get(levels.get(node.id) ?? 0) ?? 0;
    return { ...node, level, row: 0 };
  });
  return orderJobsByDependencies(leveledNodes, dependencies);
}

const NODE_WIDTH = 288;
const NODE_HEIGHT = 204;
const COLUMN_GAP = 150;
const ROW_GAP = 44;
const LEFT = 64;
const TOP = 144;
const MIN_CANVAS_WIDTH = 800;
const MIN_CANVAS_HEIGHT = 560;

export function JobStartupOrderModal({
  open,
  onOpenChange,
  initialJobId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialJobId?: number | null;
}) {
  const dragRef = useRef<{ pointerId: number; x: number; y: number; left: number; top: number; moved: boolean } | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const canvasStageRef = useRef<HTMLDivElement>(null);
  const suppressClickRef = useRef(false);
  const [dragging, setDragging] = useState(false);
  const spacePanActive = useLineageCanvasSpacePan(open);
  const [canvasZoom, setCanvasZoom] = useState(1);
  const [hoveredDependencyKey, setHoveredDependencyKey] = useState<string | null>(null);
  const [copiedJobId, setCopiedJobId] = useState<number | null>(null);
  const [selectedJobIds, setSelectedJobIds] = useState<Set<number>>(() => new Set(initialJobId == null ? [] : [initialJobId]));
  const [focusJobId, setFocusJobId] = useState<number | null>(initialJobId ?? null);
  const didAutoFitRef = useRef(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [runtimeModeFilter, setRuntimeModeFilter] = useState<'all' | 'STREAMING' | 'BATCH' | 'UNKNOWN'>('all');
  const [lineageDirection, setLineageDirection] = useState<LineageDirection>('both');
  const lineageQuery = useListJobLineage({ query: { enabled: open, refetchInterval: 5000 } });
  const debeziumJobsQuery = useListDebeziumCdcJobs({ isPager: 0, status: 'ACTIVE' }, { query: { enabled: open, refetchInterval: 5000 } });
  const edges = useMemo(
    () => (lineageQuery.data ?? []).filter((edge): edge is LineageEdge => Boolean(edge.sourceTable && edge.targetTable)),
    [lineageQuery.data],
  );
  const standaloneDebeziumJobs = useMemo(() => (debeziumJobsQuery.data?.list ?? [])
    .filter((job) => job.id != null && job.id > 0 && job.jobName)
    .map((job) => ({ id: job.id!, displayId: job.id!, name: job.jobName!, status: job.status })), [debeziumJobsQuery.data]);
  const fullTopology = useMemo(() => deriveTopology(edges, standaloneDebeziumJobs), [edges, standaloneDebeziumJobs]);
  const sourceOptions = useMemo(() => [...new Set(fullTopology.nodes.map(jobSourceLabel))].sort(), [fullTopology.nodes]);
  const focusedPathEdgeKeys = useMemo(() => {
    if (selectedJobIds.size === 0) return null;
    const paths = [...selectedJobIds].map((id) => lineagePathEdgeKeys(id, edges, lineageDirection));
    return paths.slice(1).reduce(
      (intersection, path) => new Set([...intersection].filter((edgeKey) => path.has(edgeKey))),
      paths[0],
    );
  }, [edges, lineageDirection, selectedJobIds]);
  const focusedJobIds = useMemo(() => {
    if (focusedPathEdgeKeys == null) return null;
    const jobIds = new Set(edges
      .filter((edge) => focusedPathEdgeKeys.has(lineageEdgeKey(edge)) && edge.jobId != null)
      .map((edge) => edge.jobId!));
    if (selectedJobIds.size === 1) jobIds.add([...selectedJobIds][0]);
    return jobIds;
  }, [edges, focusedPathEdgeKeys, selectedJobIds]);
  const focusedTableKeys = useMemo(() => {
    if (focusedPathEdgeKeys == null) return null;
    const tables = new Set<string>();
    edges.forEach((edge) => {
      if (!focusedPathEdgeKeys.has(lineageEdgeKey(edge))) return;
      tables.add(fullTopology.tableKey(edge.sourceTable));
      tables.add(fullTopology.tableKey(edge.targetTable));
    });
    return tables;
  }, [edges, focusedPathEdgeKeys, fullTopology]);
  const topology = useMemo(() => {
    const search = searchTerm.trim().toLocaleLowerCase();
    const pathTablesByJob = new Map<number, { sourceTables: Set<string>; targetTables: Set<string> }>();
    if (focusedPathEdgeKeys != null) {
      edges.forEach((edge) => {
        if (edge.jobId == null || !focusedPathEdgeKeys.has(lineageEdgeKey(edge))) return;
        const tables = pathTablesByJob.get(edge.jobId) ?? { sourceTables: new Set<string>(), targetTables: new Set<string>() };
        tables.sourceTables.add(edge.sourceTable);
        tables.targetTables.add(edge.targetTable);
        pathTablesByJob.set(edge.jobId, tables);
      });
    }
    const nodes = fullTopology.nodes.filter((node) => {
      const matchesSource = sourceFilter === 'all' || jobSourceLabel(node) === sourceFilter;
      const matchesRuntimeMode = runtimeModeFilter === 'all'
        || (runtimeModeFilter === 'UNKNOWN'
          ? node.runtimeModeSnapshot !== 'STREAMING' && node.runtimeModeSnapshot !== 'BATCH'
          : node.runtimeModeSnapshot === runtimeModeFilter);
      const matchesSearch = !search || node.name.toLocaleLowerCase().includes(search);
      const matchesFocus = Boolean(search) || !focusedJobIds || focusedJobIds.has(node.id);
      return matchesSource && matchesRuntimeMode && matchesSearch && matchesFocus;
    }).map((node) => {
      const pathTables = pathTablesByJob.get(node.id);
      return pathTables ? {
        ...node,
        sourceTables: [...pathTables.sourceTables].sort(),
        targetTables: [...pathTables.targetTables].sort(),
      } : node;
    });
    const visibleIds = new Set(nodes.map((node) => node.id));
    const dependencies = fullTopology.dependencies.filter((edge) =>
      visibleIds.has(edge.source)
      && visibleIds.has(edge.target)
      && (focusedTableKeys == null || edge.tables.some((table) => focusedTableKeys.has(table))),
    );
    const visibleNodes = assignVisibleLevels(nodes, dependencies);
    return {
      nodes: visibleNodes,
      dependencies,
      blockedCount: nodes.filter((node) => node.blocked).length,
      levelCount: Math.max(1, ...visibleNodes.map((node) => node.level + 1)),
    };
  }, [edges, fullTopology, focusedJobIds, focusedPathEdgeKeys, focusedTableKeys, searchTerm, sourceFilter, runtimeModeFilter]);
  const nodesById = useMemo(() => new Map(topology.nodes.map((node) => [node.id, node])), [topology.nodes]);
  const edgeRoutes = useMemo(() => {
    const outgoing = new Map<number, string[]>();
    const incoming = new Map<number, string[]>();
    const longEdges = new Map<string, number>();
    topology.dependencies.forEach((edge) => {
      const key = `${edge.source}:${edge.target}`;
      const outgoingEdges = outgoing.get(edge.source) ?? [];
      outgoingEdges.push(key);
      outgoing.set(edge.source, outgoingEdges);
      const incomingEdges = incoming.get(edge.target) ?? [];
      incomingEdges.push(key);
      incoming.set(edge.target, incomingEdges);
      const source = nodesById.get(edge.source);
      const target = nodesById.get(edge.target);
      if (source && target && target.level > source.level + 1) longEdges.set(key, longEdges.size);
    });
    const routes = new Map<string, { sourceIndex: number; sourceCount: number; targetIndex: number; targetCount: number; longEdgeIndex?: number }>();
    topology.dependencies.forEach((edge) => {
      const key = `${edge.source}:${edge.target}`;
      routes.set(key, {
        sourceIndex: outgoing.get(edge.source)!.indexOf(key),
        sourceCount: outgoing.get(edge.source)!.length,
        targetIndex: incoming.get(edge.target)!.indexOf(key),
        targetCount: incoming.get(edge.target)!.length,
        longEdgeIndex: longEdges.get(key),
      });
    });
    return { routes, longEdgeCount: longEdges.size };
  }, [topology.dependencies, nodesById]);
  const selectedJobNames = fullTopology.nodes.filter((node) => selectedJobIds.has(node.id)).map((node) => ({ id: node.id, name: node.name }));
  const maxRows = Math.max(1, ...topology.nodes.map((node) => node.row + 1));
  const topPadding = Math.max(TOP, 52 + edgeRoutes.longEdgeCount * 8);
  const contentWidth = LEFT * 2 + topology.levelCount * NODE_WIDTH + (topology.levelCount - 1) * COLUMN_GAP;
  const contentHeight = topPadding * 2 + maxRows * NODE_HEIGHT + Math.max(0, maxRows - 1) * ROW_GAP;
  const canvasWidth = Math.max(MIN_CANVAS_WIDTH, contentWidth);
  const canvasHeight = Math.max(MIN_CANVAS_HEIGHT, contentHeight);
  const offsetX = Math.floor((canvasWidth - contentWidth) / 2);
  const offsetY = Math.floor((canvasHeight - contentHeight) / 2);
  const point = (node: LineageJob) => ({
    x: offsetX + LEFT + node.level * (NODE_WIDTH + COLUMN_GAP),
    y: offsetY + topPadding + node.row * (NODE_HEIGHT + ROW_GAP),
  });
  const dependencyEntries = topology.dependencies
    .map((dependency, edgeIndex) => ({ dependency, edgeIndex }))
    .sort((a, b) => {
      const aHovered = `${a.dependency.source}:${a.dependency.target}` === hoveredDependencyKey;
      const bHovered = `${b.dependency.source}:${b.dependency.target}` === hoveredDependencyKey;
      return Number(aHovered) - Number(bHovered);
    });

  const fitCanvas = useCallback(() => {
    const container = scrollContainerRef.current;
    const stage = canvasStageRef.current;
    if (!container || !stage) return;
    const availableWidth = Math.max(1, container.clientWidth - 48);
    const availableHeight = Math.max(1, container.clientHeight - 48);
    const nextZoom = Math.max(LINEAGE_ZOOM_MIN, Math.min(LINEAGE_FIT_ZOOM_MAX, availableWidth / canvasWidth, availableHeight / canvasHeight));
    setCanvasZoom(nextZoom);
    requestAnimationFrame(() => {
      const stageRect = stage.getBoundingClientRect();
      const containerRect = container.getBoundingClientRect();
      container.scrollLeft += stageRect.left + stageRect.width / 2 - (containerRect.left + container.clientLeft + container.clientWidth / 2);
      container.scrollTop += stageRect.top + stageRect.height / 2 - (containerRect.top + container.clientTop + container.clientHeight / 2);
    });
  }, [canvasHeight, canvasWidth]);

  useEffect(() => {
    if (!open) {
      didAutoFitRef.current = false;
      return;
    }
    if (didAutoFitRef.current || !topology.nodes.length || lineageQuery.isLoading || debeziumJobsQuery.isLoading) return;
    const frame = requestAnimationFrame(() => {
      fitCanvas();
      didAutoFitRef.current = true;
    });
    return () => cancelAnimationFrame(frame);
  }, [debeziumJobsQuery.isLoading, fitCanvas, lineageQuery.isLoading, open, topology.nodes.length]);

  const zoomCanvas = (nextZoom: number, clientX?: number, clientY?: number) => {
    const container = scrollContainerRef.current;
    const stage = canvasStageRef.current;
    if (!container || !stage) return;
    const boundedZoom = clampLineageZoom(nextZoom);
    if (boundedZoom === canvasZoom) return;
    const containerRect = container.getBoundingClientRect();
    const stageRect = stage.getBoundingClientRect();
    const anchorX = clientX ?? containerRect.left + container.clientWidth / 2;
    const anchorY = clientY ?? containerRect.top + container.clientHeight / 2;
    const graphX = (anchorX - stageRect.left) / canvasZoom;
    const graphY = (anchorY - stageRect.top) / canvasZoom;
    setCanvasZoom(boundedZoom);
    requestAnimationFrame(() => {
      const updatedStageRect = stage.getBoundingClientRect();
      container.scrollLeft += updatedStageRect.left + graphX * boundedZoom - anchorX;
      container.scrollTop += updatedStageRect.top + graphY * boundedZoom - anchorY;
    });
  };

  useEffect(() => {
    if (!didAutoFitRef.current) return;
    if (selectedJobIds.size === 0) return;
    const frame = requestAnimationFrame(() => {
      const container = scrollContainerRef.current;
      if (!container) return;
      const nodes = focusJobId == null || selectedJobIds.size > 1
        ? []
        : [container.querySelector<HTMLElement>(`[data-startup-job-id="${focusJobId}"]`)].filter((node): node is HTMLElement => Boolean(node));
      const visibleNodes = nodes.length ? nodes : [...container.querySelectorAll<HTMLElement>('[data-startup-job-id]')];
      if (!visibleNodes.length) return;
      const containerBounds = container.getBoundingClientRect();
      const bounds = visibleNodes.map((node) => node.getBoundingClientRect());
      const left = Math.min(...bounds.map((node) => node.left));
      const right = Math.max(...bounds.map((node) => node.right));
      const top = Math.min(...bounds.map((node) => node.top));
      const bottom = Math.max(...bounds.map((node) => node.bottom));
      container.scrollTo({
        left: container.scrollLeft + (left + right) / 2 - containerBounds.left - container.clientWidth / 2,
        top: container.scrollTop + (top + bottom) / 2 - containerBounds.top - container.clientHeight / 2,
        behavior: 'smooth',
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedJobIds, focusJobId, searchTerm, lineageDirection, topology.nodes]);

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="作业血缘"
      titleExtra={<span className="inline-flex items-center gap-1.5 rounded-full border border-violet-200 bg-violet-50 px-2.5 py-1 text-[10px] font-semibold text-violet-700"><ListOrdered className="h-3.5 w-3.5" />依赖拓扑</span>}
      description="作业依赖与启动层级 · 空格 + 拖动平移 · Ctrl/⌘ + 滚轮缩放"
      size="fullscreen"
      showFooter={false}
      headerClassName="border-b-slate-200 bg-gradient-to-r from-violet-50/70 via-white to-white px-5 py-2.5 sm:px-7"
      bodyClassName="flex min-h-0 flex-1 flex-col overflow-hidden p-0"
      className="h-[96vh] max-h-[96vh] max-w-[99vw] rounded-2xl"
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-slate-200 bg-white px-3 py-1.5 sm:px-4">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[11px]">
          <span className="inline-flex h-7 items-center gap-1 rounded-md bg-slate-50 px-2 font-medium text-slate-600"><strong className="tabular-nums text-slate-900">{topology.nodes.length}</strong>作业</span>
          <span className="inline-flex h-7 items-center gap-1 rounded-md bg-slate-50 px-2 font-medium text-slate-600"><strong className="tabular-nums text-slate-900">{topology.dependencies.length}</strong>依赖</span>
          <span className="inline-flex h-7 items-center gap-1 rounded-md bg-violet-50 px-2 font-medium text-violet-700"><strong className="tabular-nums">{topology.levelCount}</strong>层级</span>
          <div className="flex h-7 items-center rounded-md border border-slate-200 bg-slate-50 p-0.5" role="group" aria-label="按作业流批模式过滤">
            {([['all', '全部'], ['STREAMING', '流'], ['BATCH', '批'], ['UNKNOWN', '未知']] as const).map(([mode, label]) => <button
              key={mode}
              type="button"
              aria-pressed={runtimeModeFilter === mode}
              onClick={() => setRuntimeModeFilter(mode)}
              aria-label={mode === 'STREAMING' ? '只看流处理作业' : mode === 'BATCH' ? '只看批处理作业' : `作业模式筛选：${label}`}
              title={mode === 'STREAMING' ? '流处理' : mode === 'BATCH' ? '批处理' : label}
              className={`h-6 rounded px-2 text-[10px] font-semibold transition-colors ${runtimeModeFilter === mode ? 'bg-white text-violet-800 shadow-sm ring-1 ring-slate-200' : 'text-slate-500 hover:text-slate-700'}`}
            >{mode === 'STREAMING' ? <Activity className="h-3.5 w-3.5" aria-hidden="true" /> : mode === 'BATCH' ? <Layers3 className="h-3.5 w-3.5" aria-hidden="true" /> : label}</button>)}
          </div>
          <label className="flex h-7 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 text-slate-400 transition focus-within:border-violet-300 focus-within:ring-2 focus-within:ring-violet-100">
            <Search className="h-3 w-3 shrink-0" />
            <input
              type="search"
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              placeholder="搜索作业名，如 dim"
              aria-label="按作业名称过滤"
              className="w-36 bg-transparent text-[11px] text-slate-700 outline-none placeholder:text-slate-400"
            />
          </label>
          <label className="flex h-7 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 text-[10px] text-slate-500 transition focus-within:border-violet-300 focus-within:ring-2 focus-within:ring-violet-100">
            <span className="shrink-0">来源</span>
            <select
              value={sourceFilter}
              onChange={(event) => setSourceFilter(event.target.value)}
              aria-label="按来源过滤作业"
              className="max-w-36 bg-transparent text-[11px] text-slate-700 outline-none"
            >
              <option value="all">全部来源</option>
              {sourceOptions.map((source) => <option key={source} value={source}>{source}</option>)}
            </select>
          </label>
          <div className="flex h-7 items-center rounded-md border border-slate-200 bg-slate-50 p-0.5" role="group" aria-label="血缘方向">
            {([
              ['both', '双向'],
              ['upstream', '上游'],
              ['downstream', '下游'],
            ] as const).map(([direction, label]) => <button
              key={direction}
              type="button"
              aria-pressed={lineageDirection === direction}
              onClick={() => setLineageDirection(direction)}
              className={`h-6 rounded px-2 text-[10px] font-semibold transition-colors ${lineageDirection === direction ? 'bg-white text-violet-800 shadow-sm ring-1 ring-slate-200' : 'text-slate-500 hover:text-slate-700'}`}
            >{label}</button>)}
          </div>
        </div>
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5 text-[10px] text-slate-400">
          {selectedJobIds.size ? <>
            <span className="text-violet-700">聚焦 {selectedJobIds.size} 个作业</span>
            {selectedJobNames.map(({ id, name }) => <button key={id} type="button" title={name} className="max-w-36 truncate rounded-full bg-violet-50 px-2 py-1 font-medium text-violet-700 hover:bg-violet-100" aria-label={`移除「${name}」筛选`} onClick={() => { const next = new Set(selectedJobIds); next.delete(id); setSelectedJobIds(next); setFocusJobId([...next].at(-1) ?? null); }}>{name} ×</button>)}
            <button type="button" className="rounded px-2 py-1 font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800" onClick={() => { setSelectedJobIds(new Set()); setFocusJobId(null); setSearchTerm(''); setSourceFilter('all'); }}>清除</button>
          </> : <span className="inline-flex items-center gap-1"><ArrowRight className="h-3 w-3 text-violet-500" />箭头表示启动先后 · 空格拖动 · Ctrl/⌘滚轮缩放</span>}
        </div>
      </div>

      {lineageQuery.isLoading ? (
        <div className="flex min-h-0 flex-1 items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />正在读取血缘并计算拓扑…</div>
      ) : lineageQuery.error ? (
        <div className="m-6 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">读取血缘关系失败，请关闭弹窗后重试。</div>
      ) : !topology.nodes.length ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground">
          <ListOrdered className="h-8 w-8 text-slate-300" />
          {searchTerm.trim() ? <><p>没有名称包含“{searchTerm.trim()}”的作业。</p><button type="button" className="mt-1 rounded border border-violet-200 bg-white px-3 py-1.5 text-xs font-semibold text-violet-700 hover:bg-violet-50" onClick={() => setSearchTerm('')}>清除搜索</button></> : selectedJobIds.size > 0 ? <><p>所选作业之间没有共同的关联血缘链路。</p><p className="text-xs">移除一个筛选条件，或点击“显示全部”查看完整拓扑。</p></> : <><p>当前没有包含作业的已保存血缘关系。</p><p className="text-xs">请标记需要生成血缘的 SQL 作业，再点击“生成”。</p></>}
        </div>
      ) : (
        <div className="relative min-h-0 flex-1">
        <div
          ref={scrollContainerRef}
          data-lineage-canvas
          className={`absolute inset-0 touch-none overflow-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden bg-white p-3 select-none sm:p-4 ${dragging ? 'cursor-grabbing' : spacePanActive ? 'cursor-grab' : 'cursor-default'}`}
          onPointerDownCapture={(event) => {
            const shouldPan = (event.button === 0 && spacePanActive) || event.button === 1;
            if (!shouldPan || (event.target instanceof Element && event.target.closest('[data-canvas-controls]'))) return;
            event.preventDefault();
            dragRef.current = {
              pointerId: event.pointerId,
              x: event.clientX,
              y: event.clientY,
              left: event.currentTarget.scrollLeft,
              top: event.currentTarget.scrollTop,
              moved: false,
            };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            const drag = dragRef.current;
            if (!drag || drag.pointerId !== event.pointerId) return;
            const deltaX = event.clientX - drag.x;
            const deltaY = event.clientY - drag.y;
            if (!drag.moved && Math.hypot(deltaX, deltaY) < 5) return;
            if (!drag.moved) {
              drag.moved = true;
              setDragging(true);
            }
            event.currentTarget.scrollLeft = drag.left - deltaX * LINEAGE_PAN_SPEED;
            event.currentTarget.scrollTop = drag.top - deltaY * LINEAGE_PAN_SPEED;
          }}
          onPointerUp={(event) => {
            if (dragRef.current?.pointerId !== event.pointerId) return;
            const didMove = dragRef.current.moved;
            dragRef.current = null;
            setDragging(false);
            if (didMove) {
              suppressClickRef.current = true;
              window.setTimeout(() => { suppressClickRef.current = false; }, 0);
            }
            if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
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
            zoomCanvas(lineageWheelZoom(canvasZoom, event.deltaY), event.clientX, event.clientY);
          }}
        >
          {topology.blockedCount ? (
            <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>有 {topology.blockedCount} 个作业处于循环依赖或受循环依赖阻塞的部分，已放在拓扑图末端并标红，无法给出完整启动顺序。</span>
            </div>
          ) : null}
          <div className="grid min-h-full min-w-full place-items-center" style={{ width: canvasWidth * canvasZoom, height: canvasHeight * canvasZoom }}>
          <div className="relative" style={{ width: canvasWidth * canvasZoom, height: canvasHeight * canvasZoom }}>
          <div ref={canvasStageRef} className="absolute left-0 top-0 origin-top-left bg-white" style={{ width: canvasWidth, height: canvasHeight, transform: `scale(${canvasZoom})` }}>
            <svg className="pointer-events-none absolute inset-0" width={canvasWidth} height={canvasHeight} aria-label="作业依赖连线">
              <defs>
                <marker id="startup-order-arrow" markerWidth="8" markerHeight="8" refX="6.5" refY="4" orient="auto" markerUnits="userSpaceOnUse">
                  <path d="M 0 0 L 8 4 L 0 8 Q 2 4 0 0" fill="#6d28d9" />
                </marker>
                <marker id="startup-order-arrow-cycle" markerWidth="8" markerHeight="8" refX="6.5" refY="4" orient="auto" markerUnits="userSpaceOnUse">
                  <path d="M 0 0 L 8 4 L 0 8 Q 2 4 0 0" fill="#e11d48" />
                </marker>
              </defs>
              {dependencyEntries.map(({ dependency, edgeIndex }) => {
                const source = nodesById.get(dependency.source);
                const target = nodesById.get(dependency.target);
                if (!source || !target) return null;
                const dependencyKey = `${dependency.source}:${dependency.target}`;
                const hovered = dependencyKey === hoveredDependencyKey;
                const from = point(source);
                const to = point(target);
                const route = edgeRoutes.routes.get(`${dependency.source}:${dependency.target}`);
                const sourcePortY = NODE_HEIGHT * (0.2 + 0.6 * ((route?.sourceIndex ?? 0) + 1) / ((route?.sourceCount ?? 1) + 1));
                const targetPortY = NODE_HEIGHT * (0.2 + 0.6 * ((route?.targetIndex ?? 0) + 1) / ((route?.targetCount ?? 1) + 1));
                const startX = from.x + NODE_WIDTH + 4;
                const startY = from.y + sourcePortY;
                const endX = to.x - 10;
                const endY = to.y + targetPortY;
                const bend = Math.min(110, Math.max(44, Math.abs(endX - startX) * 0.46));
                const skipsLevels = target.level > source.level + 1;
                const path = skipsLevels
                  ? (() => {
                    const laneY = offsetY + topPadding - 32 - (route?.longEdgeIndex ?? 0) * 8;
                    const radius = Math.min(72, Math.max(32, (endX - startX) * 0.12));
                    return `M ${startX} ${startY} C ${startX + radius} ${startY}, ${startX + radius} ${laneY}, ${startX + radius * 2} ${laneY} L ${endX - radius * 2} ${laneY} C ${endX - radius} ${laneY}, ${endX - radius} ${endY}, ${endX} ${endY}`;
                  })()
                  : target.level > source.level
                  ? `M ${startX} ${startY} C ${startX + bend} ${startY}, ${endX - bend} ${endY}, ${endX} ${endY}`
                  : (() => {
                    const sourceTop = { x: from.x + NODE_WIDTH / 2, y: from.y - 4 };
                    const targetTop = { x: to.x + NODE_WIDTH / 2, y: to.y - 10 };
                    const laneY = Math.min(sourceTop.y, targetTop.y) - 36 - (edgeIndex % 6) * 9;
                    return `M ${sourceTop.x} ${sourceTop.y} C ${sourceTop.x} ${sourceTop.y - 14}, ${sourceTop.x} ${laneY}, ${sourceTop.x} ${laneY} L ${targetTop.x} ${laneY} C ${targetTop.x} ${laneY}, ${targetTop.x} ${targetTop.y - 14}, ${targetTop.x} ${targetTop.y}`;
                  })();
                const blocked = source.blocked || target.blocked;
                return <g key={`${dependency.source}-${dependency.target}`}>
                  <path d={path} fill="none" stroke="white" strokeWidth={hovered ? 6 : 3} strokeLinecap="round" pointerEvents="none" />
                  <path
                    d={path}
                    fill="none"
                    stroke={hovered ? (blocked ? '#be123c' : '#5b21b6') : blocked ? '#e11d48' : '#8b5cf6'}
                    strokeWidth={hovered ? 3.2 : blocked ? 1.6 : 1.75}
                    strokeOpacity={hovered ? 1 : 0.9}
                    strokeLinecap="round"
                    strokeDasharray={blocked ? '5 5' : undefined}
                    markerEnd={`url(#startup-order-arrow${blocked ? '-cycle' : ''})`}
                    vectorEffect="non-scaling-stroke"
                    pointerEvents="stroke"
                    className="cursor-pointer"
                    onPointerEnter={() => setHoveredDependencyKey(dependencyKey)}
                    onPointerLeave={() => setHoveredDependencyKey((current) => current === dependencyKey ? null : current)}
                    aria-label={`${source.name} 依赖 ${target.name}；涉及表：${dependency.tables.join('、')}`}
                  >
                    <title>{`${source.name} → ${target.name}；依赖依据：${dependency.tables.join('、')}`}</title>
                  </path>
                </g>;
              })}
            </svg>

            {Array.from({ length: topology.levelCount }, (_, level) => {
              const isBlockedLayer = topology.nodes.some((node) => node.level === level && node.blocked);
              return <div key={`layer-${level}`} className={`absolute top-5 text-[11px] font-bold ${isBlockedLayer ? 'text-rose-700' : 'text-slate-400'}`} style={{ left: offsetX + LEFT + level * (NODE_WIDTH + COLUMN_GAP), top: offsetY + topPadding - 28 }}>
                {isBlockedLayer ? '循环/阻塞' : `启动层级 ${level + 1}`}
              </div>;
            })}

            {topology.nodes.map((node) => {
              const position = point(node);
              return <div
                key={node.id}
                data-startup-job-id={node.id}
                className="absolute"
                style={{ left: position.x, top: position.y, width: NODE_WIDTH, height: NODE_HEIGHT }}
              >
                <button
                  type="button"
                  aria-pressed={selectedJobIds.has(node.id)}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={() => {
                    const next = new Set(selectedJobIds);
                    if (next.has(node.id)) next.delete(node.id);
                    else next.add(node.id);
                    setSelectedJobIds(next);
                    setFocusJobId(next.has(node.id) ? node.id : [...next].at(-1) ?? null);
                  }}
                  className={`flex h-full w-full flex-col justify-between rounded-xl border p-3 text-left shadow-sm transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 ${node.blocked ? 'border-rose-300 bg-rose-50' : selectedJobIds.has(node.id) ? 'border-violet-500 bg-violet-50 ring-2 ring-violet-200' : 'border-violet-200 bg-white'}`}
                  aria-label={`${node.name}（作业 ID：${node.displayId}，${node.runtimeModeSnapshot === 'STREAMING' ? '流处理' : node.runtimeModeSnapshot === 'BATCH' ? '批处理' : '模式未知'}，${jobStatusLabel(node.status)}）`}
                >
                <div className="min-h-0">
                  <div className="flex items-start gap-2 pr-14">
                    <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-black ${node.blocked ? 'bg-rose-100 text-rose-700' : 'bg-violet-100 text-violet-800'}`}>
                      {node.blocked ? <AlertTriangle className="h-4 w-4" /> : node.level + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="flex min-w-0 items-start gap-1.5">
                        {jobTypeIcon(node) ? <Image src={jobTypeIcon(node)!.src} alt={jobTypeIcon(node)!.label} title={jobTypeIcon(node)!.label} width={16} height={16} className="mt-0.5 h-4 w-4 shrink-0" /> : <FileCode2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />}
                        <div className="line-clamp-2 break-all text-sm font-bold leading-5 text-slate-900">{node.name}</div>
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 text-[10px] text-slate-500">作业 ID：{node.displayId}<LineageModeIcon mode={node.runtimeModeSnapshot} className="h-3.5 w-3.5" /></div>
                      <div className="mt-0.5 text-[10px] font-semibold text-sky-700">来源：{jobSourceLabel(node)}</div>
                    </div>
                  </div>
                  <div className="mt-2 space-y-1 border-t border-slate-100 pt-1.5">
                    <Tooltip asChild side="top" content={<TableListTooltip label="读表" tables={node.sourceTables} />} tooltipClassName="max-w-[80vw] rounded-lg px-3 py-2">
                      <div tabIndex={0} role="note" aria-label={`读表，共 ${node.sourceTables.length} 张`} className="flex min-w-0 cursor-help items-center gap-1.5">
                        <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold leading-3 text-slate-500">读表</span>
                        <span className="min-w-0 truncate text-[10px] font-medium leading-4 text-slate-600">{node.sourceTables[0] ?? '—'}{node.sourceTables.length > 1 ? ` +${node.sourceTables.length - 1}` : ''}</span>
                      </div>
                    </Tooltip>
                    <Tooltip asChild side="top" content={<TableListTooltip label="写表" tables={node.targetTables} />} tooltipClassName="max-w-[80vw] rounded-lg px-3 py-2">
                      <div tabIndex={0} role="note" aria-label={`写表，共 ${node.targetTables.length} 张`} className="flex min-w-0 cursor-help items-center gap-1.5">
                        <span className="shrink-0 rounded bg-violet-50 px-1.5 py-0.5 text-[9px] font-bold leading-3 text-violet-700">写表</span>
                        <span className="min-w-0 truncate text-[10px] font-semibold leading-4 text-violet-800">{node.targetTables[0] ?? '—'}{node.targetTables.length > 1 ? ` +${node.targetTables.length - 1}` : ''}</span>
                      </div>
                    </Tooltip>
                  </div>
                </div>
                <div className="flex min-w-0 items-center justify-between gap-2">
                  <div className={`min-w-0 truncate text-[10px] font-semibold ${node.blocked ? 'text-rose-700' : 'text-violet-700'}`}>
                    {node.blocked ? '循环依赖阻塞' : `第 ${node.level + 1} 层启动`}
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1.5"><LineageRealtimeIndicator refreshSeconds={5} /><JobRuntimeStatus status={node.status} /></span>
                </div>
                </button>
                <button type="button" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => {
                  event.stopPropagation();
                  void navigator.clipboard.writeText(node.name).then(() => {
                    setCopiedJobId(node.id);
                    window.setTimeout(() => setCopiedJobId((current) => current === node.id ? null : current), 1200);
                  }).catch(() => toast.error('复制失败，请检查浏览器剪贴板权限'));
                }} aria-label={`复制作业名：${node.name}`} className="absolute right-9 top-2 inline-flex h-6 w-6 items-center justify-center rounded-md bg-white/90 text-slate-500 shadow-sm transition-colors hover:bg-violet-100 hover:text-violet-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400">
                  {copiedJobId === node.id ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
                <a href={jobDetailHref(node)} target="_blank" rel="noopener noreferrer" onPointerDown={(event) => event.stopPropagation()} aria-label={`打开作业：${node.name}（ID：${node.displayId}）`} className="absolute right-2 top-2 inline-flex h-6 w-6 items-center justify-center rounded-md bg-white/90 text-violet-600 shadow-sm transition-colors hover:bg-violet-100 hover:text-violet-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400">
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>;
            })}
          </div>
          </div>
        </div>
        </div>
        <div className="absolute bottom-3 right-3 z-20 inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-white/95 p-1 shadow-md">
          <span className="px-2 text-[10px] text-slate-400">空格拖动 · Ctrl/⌘滚轮</span>
          <button type="button" onClick={() => zoomCanvas(canvasZoom - LINEAGE_ZOOM_STEP)} disabled={canvasZoom <= LINEAGE_ZOOM_MIN} aria-label="缩小作业血缘画布" className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"><Minus className="h-4 w-4" /></button>
          <span className="min-w-12 text-center text-xs font-semibold tabular-nums text-slate-600">{Math.round(canvasZoom * 100)}%</span>
          <button type="button" onClick={() => zoomCanvas(canvasZoom + LINEAGE_ZOOM_STEP)} disabled={canvasZoom >= LINEAGE_ZOOM_MAX} aria-label="放大作业血缘画布" className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"><Plus className="h-4 w-4" /></button>
          <button type="button" onClick={fitCanvas} aria-label="适应并居中作业血缘画布" title="适应画布" className="inline-flex h-8 w-8 items-center justify-center rounded-md text-violet-700 hover:bg-violet-50"><Maximize className="h-3.5 w-3.5" /></button>
        </div>
        </div>
      )}
    </Modal>
  );
}

function JobRuntimeStatus({ status }: { status?: string }) {
  const meta: Record<string, { label: string; className: string }> = {
    ACTIVE: { label: '已启用', className: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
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
