// @vitest-environment jsdom
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { TENANT_HEADER, type PageResponseNotificationRecordResponse } from '@/shared/api';
import { useTenantStore } from '@/stores/tenant-store';
import { useWorkspaceNotifications } from './use-workspace-notifications';

function Notifications({ tenantSlug }: { tenantSlug: string }) {
  const { notifications, markNotificationRead, markAllNotificationsRead } = useWorkspaceNotifications(tenantSlug, true, false);
  return (
    <>
      <button onClick={() => markNotificationRead(1)}>Mark one</button>
      <button onClick={markAllNotificationsRead}>Mark all</button>
      <output>{notifications.map((record) => `${record.title}: ${record.readAt ? 'read' : 'unread'}`).join(', ')}</output>
    </>
  );
}

it('refreshes notifications missed while the stream was reconnecting', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  notifyManager.setScheduler(queueMicrotask);
  const streams: FakeEventSource[] = [];
  class FakeEventSource extends EventTarget {
    onerror: (() => void) | null = null;
    onopen: (() => void) | null = null;
    close = vi.fn();

    constructor() {
      super();
      streams.push(this);
    }
  }
  vi.stubGlobal('EventSource', FakeEventSource);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement('div');
  const root = createRoot(container);
  let title = 'initial';
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
    Response.json({ code: 0, data: { list: [{ id: 1, title }] } }));

  try {
    await act(async () => root.render(<QueryClientProvider client={client}><Notifications tenantSlug="alpha" /></QueryClientProvider>));
    const stream = streams[0]!;
    await act(async () => stream.onopen?.());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => stream.onerror?.());
    expect(container.querySelector('output')?.textContent).toBe('initial: unread');

    title = 'arrived during reconnect';
    await act(async () => stream.onopen?.());
    expect(container.querySelector('output')?.textContent).toBe('arrived during reconnect: unread');
  } finally {
    await act(async () => root.unmount());
    client.clear();
    fetchMock.mockRestore();
    notifyManager.setScheduler((callback) => setTimeout(callback, 0));
    vi.unstubAllGlobals();
  }
});

it.each([['Mark one', '/api/notifications/1:read'], ['Mark all', '/api/notifications:read-all?channelType=inapp']])(
  'keeps a delayed %s response in its original workspace',
  async (action, mutationUrl) => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    notifyManager.setScheduler(queueMicrotask);
    const eventSources: FakeEventSource[] = [];
    class FakeEventSource extends EventTarget {
      onerror = null;
      close = vi.fn();

      constructor(readonly url: string) {
        super();
        eventSources.push(this);
      }
    }
    vi.stubGlobal('EventSource', FakeEventSource);
    document.cookie = 'XSRF-TOKEN=test-token';
    const initialTenantSlug = useTenantStore.getState().selectedTenantSlug;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const container = document.createElement('div');
    const root = createRoot(container);
    let finishMutation!: (response: Response) => void;
    const pendingMutation = new Promise<Response>((resolve) => { finishMutation = resolve; });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, request) => {
      if (request?.method === 'POST') return pendingMutation;
      const slug = new Headers(request?.headers).get(TENANT_HEADER);
      return Response.json({ code: 0, data: { list: [{ id: 1, title: slug }] } });
    });

    async function renderTenant(tenantSlug: string) {
      await act(async () => {
        useTenantStore.setState({ selectedTenantSlug: tenantSlug });
        root.render(<QueryClientProvider client={client}><Notifications tenantSlug={tenantSlug} /></QueryClientProvider>);
      });
    }

    try {
      await renderTenant('alpha');
      expect(container.querySelector('output')?.textContent).toBe('alpha: unread');
      await act(async () => {
        Array.from(container.querySelectorAll('button')).find((button) => button.textContent === action)?.click();
      });
      const mutation = fetchMock.mock.calls.find(([, request]) => request?.method === 'POST');
      expect(mutation?.[0]).toBe(mutationUrl);
      expect(new Headers(mutation?.[1]?.headers).get(TENANT_HEADER)).toBe('alpha');

      await renderTenant('beta');
      expect(container.querySelector('output')?.textContent).toBe('beta: unread');
      expect(eventSources.map(({ url }) => new URL(url, 'http://localhost').searchParams.get('tenantSlug')))
        .toEqual(['alpha', 'beta']);
      expect(eventSources[0]?.close).toHaveBeenCalledOnce();

      await act(async () => {
        finishMutation(Response.json({ code: 0, data: { id: 1, title: 'alpha', readAt: '2026-11-26T12:00:00Z' } }));
      });
      expect(client.getMutationCache().getAll()[0]?.state.status).toBe('success');
      const [, alphaPage] = client.getQueriesData<PageResponseNotificationRecordResponse>({
        predicate: ({ queryKey }) => queryKey.at(-1) === 'alpha',
      })[0] ?? [];
      expect(alphaPage?.list?.[0]?.readAt).toEqual(expect.any(String));
      expect(container.querySelector('output')?.textContent).toBe('beta: unread');
    } finally {
      await act(async () => root.unmount());
      client.clear();
      useTenantStore.setState({ selectedTenantSlug: initialTenantSlug });
      document.cookie = 'XSRF-TOKEN=; max-age=0';
      fetchMock.mockRestore();
      notifyManager.setScheduler((callback) => setTimeout(callback, 0));
      vi.unstubAllGlobals();
    }
  },
);
