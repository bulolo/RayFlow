import { describe, expect, it } from 'vitest';
import { jobNameError } from '@/features/development/lib/job-name';

describe('job name validation', () => {
  it('rejects blank names and underscores', () => {
    expect(jobNameError('')).toBe('请输入作业名称');
    expect(jobNameError('daily_sales')).toBe('作业名称不能包含下划线 _');
  });

  it('accepts names without underscores', () => {
    expect(jobNameError('daily-sales')).toBeUndefined();
  });
});
