// @vitest-environment jsdom
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { useTenantStore } from '@/stores/tenant-store';
import { useWorkspaceFlinkRuntimes } from './use-workspace-flink-runtimes';

const { listFlinkRuntimes } = vi.hoisted(() => ({ listFlinkRuntimes: vi.fn() }));
vi.mock('@/shared/api', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/shared/api')>(),
  listFlinkRuntimes,
}));

function RuntimeNames() {
  const { data } = useWorkspaceFlinkRuntimes();
  return <output>{data?.map((runtime) => runtime.clusterName).join(', ')}</output>;
}

it('loads all runtime pages and starts a new query when the workspace changes', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  notifyManager.setScheduler(queueMicrotask);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement('div');
  const root = createRoot(container);
  const initialTenantSlug = useTenantStore.getState().selectedTenantSlug;

  listFlinkRuntimes.mockImplementation(async ({ page }) => {
    const tenantSlug = useTenantStore.getState().selectedTenantSlug;
    return {
      list: [{ id: page, clusterName: `${tenantSlug}-${page}` }],
      pagination: { pages: 2 },
    };
  });

  try {
    useTenantStore.setState({ selectedTenantSlug: 'first' });
    await act(async () => {
      root.render(<QueryClientProvider client={client}><RuntimeNames /></QueryClientProvider>);
    });
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(container.textContent).toBe('first-1, first-2');
    });
    expect(listFlinkRuntimes).toHaveBeenNthCalledWith(1, { isPager: 1, page: 1, size: 200 }, { signal: expect.any(AbortSignal) });
    expect(listFlinkRuntimes).toHaveBeenNthCalledWith(2, { isPager: 1, page: 2, size: 200 }, { signal: expect.any(AbortSignal) });

    await act(async () => useTenantStore.setState({ selectedTenantSlug: 'second' }));
    expect(container.textContent).not.toContain('first');
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(container.textContent).toBe('second-1, second-2');
    });
  } finally {
    await act(async () => root.unmount());
    client.clear();
    useTenantStore.setState({ selectedTenantSlug: initialTenantSlug });
    notifyManager.setScheduler((callback) => setTimeout(callback, 0));
    vi.unstubAllGlobals();
  }
});
