import { expect, it } from 'vitest';
import {
  assignVisibleJobLevels,
  deriveJobStartupTopology,
  lineageEdgeKey,
  lineagePathEdgeKeys,
  type LineageEdge,
} from './job-startup-topology';

it('builds startup dependencies from a Debezium source through downstream Flink jobs', () => {
  const edges: LineageEdge[] = [
    { jobId: -7, jobType: 'DEBEZIUM', sourceTable: 'sales.orders', targetTable: 'topics.orders' },
    { jobId: 1, sourceTable: 'topics.orders', targetTable: 'lake.clean' },
    { jobId: 2, sourceTable: 'clean', targetTable: 'sales.orders' },
  ];

  const topology = deriveJobStartupTopology(edges);
  expect(topology.dependencies).toEqual([
    { source: -7, target: 1, tables: ['topics.orders'] },
    { source: 1, target: 2, tables: ['lake.clean'] },
  ]);
  expect(topology.nodes.map(({ id, level }) => [id, level]).sort((a, b) => a[1] - b[1]))
    .toEqual([[-7, 0], [1, 1], [2, 2]]);
  expect(lineagePathEdgeKeys(1, edges, 'upstream')).toEqual(new Set([lineageEdgeKey(edges[1]), lineageEdgeKey(edges[0])]));
});

it('keeps cyclic jobs visible and compacts the canvas when the cycle is the only visible layer', () => {
  const topology = deriveJobStartupTopology([
    { jobId: 1, sourceTable: 'a', targetTable: 'b' },
    { jobId: 2, sourceTable: 'b', targetTable: 'a' },
  ]);

  expect(topology.blockedCount).toBe(2);
  const visible = assignVisibleJobLevels(topology.nodes, topology.dependencies);
  expect(visible.map(({ level, blocked }) => ({ level, blocked }))).toEqual([
    { level: 0, blocked: true },
    { level: 0, blocked: true },
  ]);
});
