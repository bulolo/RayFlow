import type { WorkflowEdge, WorkflowNode } from '@/features/scheduler/types';

export interface WorkflowNodeSize {
  width: number;
  height: number;
}

type LayoutNode = Pick<WorkflowNode, 'id' | 'x' | 'y' | 'jobName'>;

const MIN_NODE_WIDTH = 256;
const MIN_NODE_HEIGHT = 164;
const COLUMN_GAP = 160;
const ROW_GAP = 48;

export function layoutWorkflowNodes<T extends LayoutNode>(
  nodes: T[],
  edges: Pick<WorkflowEdge, 'from' | 'to'>[],
  sizes: ReadonlyMap<string, WorkflowNodeSize> = new Map(),
): T[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const indegree = new Map(nodes.map((node) => [node.id, 0]));
  const outgoing = new Map(nodes.map((node) => [node.id, [] as string[]]));
  edges.forEach((edge) => {
    if (!byId.has(edge.from) || !byId.has(edge.to)) return;
    indegree.set(edge.to, (indegree.get(edge.to) ?? 0) + 1);
    outgoing.get(edge.from)?.push(edge.to);
  });
  const compare = (left: T, right: T) =>
    left.y - right.y || left.x - right.x || left.jobName.localeCompare(right.jobName);
  const layer = new Map(nodes.map((node) => [node.id, 0]));
  const queue = nodes.filter((node) => indegree.get(node.id) === 0).sort(compare);
  const visited = new Set<string>();
  for (let index = 0; index < queue.length; index += 1) {
    const current = queue[index];
    if (visited.has(current.id)) continue;
    visited.add(current.id);
    (outgoing.get(current.id) ?? []).forEach((nextId) => {
      layer.set(nextId, Math.max(layer.get(nextId) ?? 0, (layer.get(current.id) ?? 0) + 1));
      const degree = (indegree.get(nextId) ?? 0) - 1;
      indegree.set(nextId, degree);
      if (degree === 0) queue.push(byId.get(nextId)!);
    });
  }

  const columns = new Map<number, T[]>();
  nodes.forEach((node) => {
    const column = visited.has(node.id) ? (layer.get(node.id) ?? 0) : 0;
    const items = columns.get(column) ?? [];
    items.push(node);
    columns.set(column, items);
  });
  const positions = new Map<string, { x: number; y: number }>();
  let x = 60;
  [...columns.entries()].sort(([left], [right]) => left - right).forEach(([, items]) => {
    let y = 80;
    let width = MIN_NODE_WIDTH;
    items.sort(compare).forEach((node) => {
      positions.set(node.id, { x, y });
      // Parallel nodes share a column. Advance past the full rendered card, including descriptions and badges.
      y += Math.max(MIN_NODE_HEIGHT, sizes.get(node.id)?.height ?? 0) + ROW_GAP;
      width = Math.max(width, sizes.get(node.id)?.width ?? 0);
    });
    x += width + COLUMN_GAP;
  });
  return nodes.map((node) => ({ ...node, ...positions.get(node.id)! }));
}
