import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { formatBackendUtcDateTime } from '@/lib/date';
import { JobReferencesPanel } from './job-references-panel';

const { canReadScheduler } = vi.hoisted(() => ({ canReadScheduler: vi.fn() }));
vi.mock('@/shared/auth/workspace-permissions', () => ({
  useWorkspacePermissions: () => ({ data: undefined }),
  hasWorkspacePermission: canReadScheduler,
}));

it('links each scheduler reference to its workflow ID even when names match', () => {
  const nextRunTime = '2026-12-04T01:00:00';
  const job = {
    schedulerWorkflowReferences: [
      { workflowId: 41, workflowName: '每日同步', cron: '0 0 9 * * ?', period: '每天 09:00', status: 'ACTIVE', nextRunTime },
      { workflowId: 57, workflowName: '每日同步', cron: '0 0 10 * * ?', status: 'PAUSED', nextRunTime },
      { workflowId: 63, workflowName: '手动同步' },
    ],
  };
  canReadScheduler.mockReturnValue(true);
  const html = renderToStaticMarkup(<JobReferencesPanel job={job} />);
  expect(html).toContain('href="/scheduler?mode=designer&amp;workflowId=41"');
  expect(html).toContain('href="/scheduler?mode=designer&amp;workflowId=57"');
  expect(html).toContain('每天 09:00');
  expect(html).toContain(`下次调度：${formatBackendUtcDateTime(nextRunTime)}`);
  expect(html).toContain('0 0 10 * * ?');
  expect(html).toContain('下次调度：已暂停');
  expect(html).toContain('仅手动运行');

  canReadScheduler.mockReturnValue(false);
  const restrictedHtml = renderToStaticMarkup(<JobReferencesPanel job={job} />);
  expect(restrictedHtml).toContain('每日同步');
  expect(restrictedHtml).not.toContain('href=');
  expect(restrictedHtml).not.toContain('下次调度');
});
