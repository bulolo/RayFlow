import { describe, expect, it } from 'vitest';
import { toggleVisibleMigrationJobs } from './migration-selection';

describe('migration selection', () => {
  it('fills remaining capacity even when the first visible jobs are already selected', () => {
    const current = new Set(Array.from({ length: 98 }, (_, index) => `job-${index}`));
    const next = toggleVisibleMigrationJobs(current, ['job-0', 'job-1', 'new-a', 'new-b', 'new-c']);
    expect(next.size).toBe(100);
    expect(next.has('new-a')).toBe(true);
    expect(next.has('new-b')).toBe(true);
    expect(next.has('new-c')).toBe(false);
    expect(current.size).toBe(98);
  });

  it('deselects visible jobs without clearing selections hidden by search', () => {
    expect([...toggleVisibleMigrationJobs(new Set(['visible', 'hidden']), ['visible'])]).toEqual(['hidden']);
  });

  it('does not spend multiple slots on duplicate names', () => {
    expect([...toggleVisibleMigrationJobs(new Set(), ['a', 'a', 'b'])]).toEqual(['a', 'b']);
  });
});
