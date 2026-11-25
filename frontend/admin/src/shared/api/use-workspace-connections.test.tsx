// @vitest-environment jsdom
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { useWorkspaceServerConnections } from './use-workspace-connections';

const { listServerConnections } = vi.hoisted(() => ({ listServerConnections: vi.fn() }));
vi.mock('@/shared/api', () => ({ listServerConnections }));

function ServerNames() {
  const { data, refetch } = useWorkspaceServerConnections();
  return <button type="button" onClick={() => void refetch()}>{data?.[0]?.connectionName}</button>;
}

it('shares a connection refresh across screens observing the same workspace', async () => {
  listServerConnections
    .mockResolvedValueOnce({ list: [{ id: 1, connectionName: 'before' }] })
    .mockResolvedValueOnce({ list: [{ id: 1, connectionName: 'after' }] });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  notifyManager.setScheduler(queueMicrotask);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement('div');
  const root = createRoot(container);

  try {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <ServerNames />
          <ServerNames />
        </QueryClientProvider>,
      );
    });

    const buttons = [...container.querySelectorAll('button')];
    expect(buttons.map((button) => button.textContent)).toEqual(['before', 'before']);
    expect(listServerConnections).toHaveBeenCalledTimes(1);
    await act(async () => buttons[0].click());

    expect(buttons.map((button) => button.textContent)).toEqual(['after', 'after']);
    expect(listServerConnections).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => root.unmount());
    client.clear();
    notifyManager.setScheduler((callback) => setTimeout(callback, 0));
    vi.unstubAllGlobals();
  }
});
