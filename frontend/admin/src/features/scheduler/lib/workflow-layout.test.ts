import { describe, expect, it } from 'vitest';
import { layoutWorkflowNodes, type WorkflowNodeSize } from './workflow-layout';

const node = (id: string, y = 0) => ({ id, jobName: id, x: 0, y });

function expectNoOverlap(
  nodes: ReturnType<typeof node>[],
  sizes: ReadonlyMap<string, WorkflowNodeSize>,
) {
  for (let i = 0; i < nodes.length; i += 1) {
    for (let j = i + 1; j < nodes.length; j += 1) {
      const a = nodes[i];
      const b = nodes[j];
      const aSize = sizes.get(a.id) ?? { width: 256, height: 164 };
      const bSize = sizes.get(b.id) ?? { width: 256, height: 164 };
      expect(
        a.x + aSize.width <= b.x || b.x + bSize.width <= a.x
        || a.y + aSize.height <= b.y || b.y + bSize.height <= a.y,
        `${a.id} overlaps ${b.id}`,
      ).toBe(true);
    }
  }
}

describe('layoutWorkflowNodes', () => {
  it('separates parallel cards taller than the old 210px row spacing', () => {
    const nodes = [node('a'), node('b'), node('c')];
    const sizes = new Map([
      ['a', { width: 256, height: 320 }],
      ['b', { width: 256, height: 268 }],
      ['c', { width: 256, height: 250 }],
    ]);
    const result = layoutWorkflowNodes(nodes, [], sizes);
    expectNoOverlap(result, sizes);
    expect(result[1].y - result[0].y).toBe(368);
    expect(result[2].y - result[1].y).toBe(316);
    expect(nodes.every((item) => item.x === 0 && item.y === 0)).toBe(true);
    expect(layoutWorkflowNodes(result, [], sizes)).toEqual(result);
  });

  it('keeps forked branches and their join in dependency order without overlap', () => {
    const nodes = ['start', 'left', 'right', 'join', 'independent'].map((id) => node(id));
    const edges = [
      { from: 'start', to: 'left' }, { from: 'start', to: 'right' },
      { from: 'left', to: 'join' }, { from: 'right', to: 'join' },
    ];
    const sizes = new Map(nodes.map((item) => [item.id, { width: 300, height: 310 }]));
    const result = layoutWorkflowNodes(nodes, edges, sizes);
    const byId = new Map(result.map((item) => [item.id, item]));
    expectNoOverlap(result, sizes);
    edges.forEach((edge) => expect(byId.get(edge.to)!.x - byId.get(edge.from)!.x).toBeGreaterThanOrEqual(460));
    expect(byId.get('left')!.x).toBe(byId.get('right')!.x);
    expect(layoutWorkflowNodes(result, edges, sizes)).toEqual(result);
  });

  it('handles disconnected parallel chains and ignores dangling edges', () => {
    const nodes = [node('a'), node('b', 100), node('c'), node('d', 100)];
    const edges = [{ from: 'a', to: 'c' }, { from: 'b', to: 'd' }, { from: 'missing', to: 'd' }];
    const sizes = new Map(nodes.map((item) => [item.id, { width: 256, height: 280 }]));
    const result = layoutWorkflowNodes(nodes, edges, sizes);
    expectNoOverlap(result, sizes);
    expect(result[0].y).toBe(result[2].y);
    expect(result[1].y).toBe(result[3].y);
    expect(result[2].x).toBeGreaterThan(result[0].x);
  });

  it('places every node safely even with a cycle or unavailable measurements', () => {
    const nodes = [node('a'), node('b'), node('c')];
    const result = layoutWorkflowNodes(nodes, [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }]);
    expect(result).toHaveLength(3);
    expectNoOverlap(result, new Map());
    expect(result.every((item) => Number.isFinite(item.x) && Number.isFinite(item.y))).toBe(true);
    expect(layoutWorkflowNodes([], [])).toEqual([]);
  });
});
