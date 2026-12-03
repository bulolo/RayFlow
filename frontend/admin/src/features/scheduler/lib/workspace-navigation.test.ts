import { describe, expect, it } from 'vitest';
import { buildSchedulerWorkspaceUrl } from '@/shared/domain/scheduler-workspace-navigation';

describe('buildSchedulerWorkspaceUrl', () => {
  it('sets designer state while preserving unrelated query parameters', () => {
    expect(buildSchedulerWorkspaceUrl('/scheduler', 'tab=history', 'designer', 42))
      .toBe('/scheduler?tab=history&mode=designer&workflowId=42');
  });

  it('removes only scheduler state when returning to the workflow list', () => {
    expect(buildSchedulerWorkspaceUrl(
      '/scheduler',
      'tab=history&mode=designer&workflowId=42',
      'workflows',
    )).toBe('/scheduler?tab=history');
  });
});
