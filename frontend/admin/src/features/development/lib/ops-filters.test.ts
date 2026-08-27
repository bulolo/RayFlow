import { describe, expect, it } from 'vitest';
import {
  opsK8sStatusFilters,
  opsStatusFilterLabel,
  opsStatusFilters,
  opsStatusParam,
} from '@/features/development/lib/ops-filters';

describe('operations filters', () => {
  it('covers every job status shown by the operations table', () => {
    expect(opsStatusFilters).toEqual([
      'all',
      'running',
      'submitting',
      'abnormal',
      'created',
      'suspended',
      'canceled',
      'finished',
    ]);
    expect(opsStatusFilterLabel('submitting')).toBe('提交中');
    expect(opsStatusFilterLabel('suspended')).toBe('已暂停');
    expect(opsStatusParam('submitting')).toBe('SUBMITTING');
    expect(opsStatusParam('suspended')).toBe('SUSPENDED');
  });

  it('keeps K8s lifecycle filters separate from job status filters', () => {
    expect(opsK8sStatusFilters).toContain('deploying');
    expect(opsK8sStatusFilters).toContain('not_running');
    expect(opsK8sStatusFilters).toContain('non_k8s');
    expect(opsStatusFilters).not.toContain('deploying');
    expect(opsStatusFilters).not.toContain('not_running');
    expect(opsStatusFilters).not.toContain('non_k8s');
  });
});
