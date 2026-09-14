import { describe, expect, it } from 'vitest';
import { getDragScrollSpeed } from './use-job-tree-auto-scroll';

describe('job tree drag auto-scroll', () => {
  it('scrolls in both directions and accelerates near the edge', () => {
    expect(getDragScrollSpeed(100, 100, 700)).toBe(-600);
    expect(getDragScrollSpeed(700, 100, 700)).toBe(600);
    expect(getDragScrollSpeed(684, 100, 700)).toBeGreaterThan(getDragScrollSpeed(652, 100, 700));
    expect(getDragScrollSpeed(116, 100, 700)).toBeLessThan(getDragScrollSpeed(148, 100, 700));
  });

  it('stops in the middle and outside the list', () => {
    for (const y of [99, 164, 400, 636, 701]) {
      expect(getDragScrollSpeed(y, 100, 700)).toBe(0);
    }
  });

  it('keeps a neutral middle area even for short lists', () => {
    expect(getDragScrollSpeed(125, 100, 150)).toBe(0);
    expect(getDragScrollSpeed(101, 100, 150)).toBeLessThan(0);
    expect(getDragScrollSpeed(149, 100, 150)).toBeGreaterThan(0);
    expect(getDragScrollSpeed(100, 100, 100)).toBe(0);
  });
});
