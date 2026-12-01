// @vitest-environment jsdom

import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { VariablesPanel } from './variables-panel';

it('opens the referenced job list and navigates to a selected job', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  notifyManager.setScheduler(queueMicrotask);
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({ code: 0, data: [{ id: 71, jobName: 'dwd-orders', jobType: 'SQL' }] }),
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  const openJob = vi.fn();
  const noop = async () => {};
  try {
    await act(async () => {
      root.render(<QueryClientProvider client={queryClient}>
        <VariablesPanel currentPlaceholders={[]} deleting={false} isLoading={false}
          onCreate={noop} onUpdate={noop} onDelete={noop} onOpenJob={openJob}
          variables={[{ id: 4, variableName: 'catalog', referenceJobCount: 1 }]}
        />
      </QueryClientProvider>);
    });
    expect(fetchMock).not.toHaveBeenCalled();
    const count = [...container.querySelectorAll('button')].find((button) => button.textContent?.trim() === '引用 1 个作业');
    expect(count).toBeDefined();
    await act(async () => count?.click());
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('dwd-orders');
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/api/variables/4/job-references');
    const job = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
      .find((button) => button.textContent === 'dwd-orders');
    await act(async () => job?.click());
    expect(openJob).toHaveBeenCalledWith(71);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    queryClient.clear();
    fetchMock.mockRestore();
    notifyManager.setScheduler((callback) => { setTimeout(callback, 0); });
    vi.unstubAllGlobals();
  }
});
