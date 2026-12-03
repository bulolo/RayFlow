// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { SchedulerExecutionLogsModal } from './scheduler-execution-logs-modal';

it('shows the scheduler as the runner in the list and detail of a scheduled execution', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  try {
    await act(async () => root.render(
      <SchedulerExecutionLogsModal
        open
        workflow={null}
        executions={[
          { id: 1, triggerType: 'SCHEDULE', creatorName: '工作流创建人' },
          { id: 2, triggerType: 'MANUAL', creatorName: '手动操作人' },
        ]}
        selectedExecutionId={1}
        loadingDetails={false}
        loadingExecutions={false}
        logs={[]}
        nodes={[]}
        onClose={vi.fn()}
        onRefresh={vi.fn()}
        onSelectExecution={vi.fn()}
      />,
    ));
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.textContent?.match(/运行人：系统调度/g)).toHaveLength(2);
    expect(dialog?.textContent).toContain('运行人：手动操作人');
    expect(dialog?.textContent).not.toContain('工作流创建人');
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
