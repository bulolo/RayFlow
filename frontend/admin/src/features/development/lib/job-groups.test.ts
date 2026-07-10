import { describe, expect, it } from 'vitest';
import { buildGroupTree, groupPathChain, normalizeGroupPath } from '@/features/development/lib/job-groups';

describe('job group paths', () => {
  it('normalizes and expands nested paths', () => {
    expect(normalizeGroupPath(' team / stream// prod ')).toBe('team/stream/prod');
    expect(groupPathChain('team/stream/prod')).toEqual(['team', 'team/stream', 'team/stream/prod']);
  });

  it('builds nested totals', () => {
    const tree = buildGroupTree([
      { key: 'team', rows: [{ id: 1 }] },
      { key: 'team/prod', rows: [{ id: 2 }, { id: 3 }] },
    ]);
    expect(tree).toHaveLength(1);
    expect(tree[0]?.total).toBe(3);
    expect(tree[0]?.children[0]?.key).toBe('team/prod');
  });
});
