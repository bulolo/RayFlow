import { describe, expect, it } from 'vitest';
import { appendJobTabIds, jobIdsFromTabs, jobTabIdsByIndex, otherJobTabIds } from '@/features/development/lib/job-tabs';

const tabs = [
  { id: 10, jobName: 'source' },
  { id: 20, jobName: 'dwd' },
  { id: 30, jobName: 'ads' },
];

describe('development job tabs', () => {
  it('extracts valid tab ids', () => {
    expect(jobIdsFromTabs([...tabs, { jobName: 'draft' }])).toEqual([10, 20, 30]);
  });

  it('selects all tabs except the current one', () => {
    expect(otherJobTabIds(tabs, 20)).toEqual([10, 30]);
  });

  it('selects tabs by visual index', () => {
    expect(jobTabIdsByIndex(tabs, (index) => index < 1)).toEqual([10]);
    expect(jobTabIdsByIndex(tabs, (index) => index > 1)).toEqual([30]);
  });

  it('keeps the URL-selected first tab when another job is opened', () => {
    expect(appendJobTabIds([], 10, 20)).toEqual([10, 20]);
    expect(appendJobTabIds([10, 20], 10, 20)).toEqual([10, 20]);
  });
});
