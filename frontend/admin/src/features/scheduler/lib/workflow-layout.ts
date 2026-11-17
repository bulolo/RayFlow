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
  const incoming = new Map(nodes.map((node) => [node.id, [] as string[]]));
  edges.forEach((edge) => {
    if (!byId.has(edge.from) || !byId.has(edge.to)) return;
    indegree.set(edge.to, (indegree.get(edge.to) ?? 0) + 1);
    outgoing.get(edge.from)?.push(edge.to);
    incoming.get(edge.to)?.push(edge.from);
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

  const positions = new Map<string, { x: number; y: number }>();
  const columns = new Map<number, T[]>();
  nodes.forEach((node) => {
    const column = visited.has(node.id) ? (layer.get(node.id) ?? 0) : 0;
    const items = columns.get(column) ?? [];
    items.push(node);
    columns.set(column, items);
  });
  let x = 60;
  const maxLayer = Math.max(0, ...columns.keys());
  for (let column = 0; column <= maxLayer; column += 1) {
    const items = columns.get(column) ?? [];
    if (!items.length) continue;

    const desiredY = (node: T) => {
      const parentPositions = (incoming.get(node.id) ?? [])
        .map((parentId) => positions.get(parentId)?.y)
        .filter((value): value is number => value !== undefined);
      if (!parentPositions.length) return node.y;
      return parentPositions.reduce((sum, value) => sum + value, 0) / parentPositions.length;
    };
    if (column === 0) {
      items.sort(compare);
    } else {
      items.sort((left, right) => desiredY(left) - desiredY(right) || compare(left, right));
    }

    let previousBottom = Number.NEGATIVE_INFINITY;
    let width = MIN_NODE_WIDTH;
    items.forEach((node) => {
      const y = Math.max(column === 0 ? 80 : desiredY(node), previousBottom + ROW_GAP);
      positions.set(node.id, { x, y });
      // Keep each branch on its parent's visual lane; only move nodes down when cards in this column would overlap.
      previousBottom = y + Math.max(MIN_NODE_HEIGHT, sizes.get(node.id)?.height ?? 0);
      width = Math.max(width, sizes.get(node.id)?.width ?? 0);
    });
    x += width + COLUMN_GAP;
  }
  return nodes.map((node) => ({ ...node, ...positions.get(node.id)! }));
}
