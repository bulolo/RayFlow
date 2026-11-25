import type { JobLineageResponse } from '@/shared/api';

export type LineageEdge = JobLineageResponse & { sourceTable: string; targetTable: string };
export interface LineageJob {
  id: number;
  displayId: number;
  name: string;
  jobType?: string;
  status?: string;
  runtimeModeSnapshot?: string;
  sourceTables: string[];
  sourceTypes: string[];
  targetTables: string[];
  level: number;
  row: number;
  blocked: boolean;
}
type LineageDependency = { source: number; target: number; tables: string[] };
export type LineageDirection = 'both' | 'upstream' | 'downstream';

export function lineageEdgeKey(edge: LineageEdge) {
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

export function lineagePathEdgeKeys(selectedJobId: number, edges: LineageEdge[], direction: LineageDirection) {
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

function orderJobsByDependencies(nodes: LineageJob[], dependencies: LineageDependency[]) {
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

export function deriveJobStartupTopology(lineage: LineageEdge[], standaloneDebeziumJobs: Array<{ id: number; displayId: number; name: string; status?: string }> = []) {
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
  const dependencies: LineageDependency[] = [...dependencyTables.entries()].map(([key, tables]) => {
    const [source, target] = key.split(':').map(Number);
    return { source, target, tables: [...tables].sort() };
  });

  const orderedNodes = orderJobsByDependencies(nodes, dependencies);
  return { nodes: orderedNodes, dependencies, tableKey: canonicalTable, blockedCount: blockedIds.size, levelCount: Math.max(1, ...nodes.map((node) => node.level + 1)) };
}

export function assignVisibleJobLevels(nodes: LineageJob[], dependencies: LineageDependency[]) {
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
